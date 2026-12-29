require("dotenv").config();
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const {
  Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder,
  PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder,
  StringSelectMenuBuilder, ButtonBuilder, ButtonStyle
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const DB_CHANNEL_NAME = process.env.DATABASE_CHANNEL_NAME || "ticket-database";
const OWNER_IDS = (process.env.BOT_OWNER_IDS || "").split(",").map(x => x.trim()).filter(Boolean);
if (!TOKEN || !CLIENT_ID || !GUILD_ID) {
  console.error("Missing DISCORD_TOKEN, CLIENT_ID, or GUILD_ID in environment.");
  process.exit(1);
}

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_PATH = path.join(DATA_DIR, "tickets.json");
fs.mkdirSync(DATA_DIR, { recursive: true });
const defaultDB = () => ({
  version: 1,
  config: {
    supportRoleIds: [],
    ticketCategoryId: null,
    databaseChannelId: null,
    panel: {
      title: "🎟️ BloxBank™ | Ticket Centre",
      description: "Welcome to the BloxBank Support Centre!\n\nPlease select the relevant category below to open a private ticket with our staff team.",
      footer: "BloxBank™ · Dedicated Support",
      rules: [
        "Do not open multiple tickets.",
        "Be respectful towards staff.",
        "Provide relevant information.",
        "Do not repeatedly ping staff.",
        "Never share passwords or payment credentials."
      ]
    },
    welcome: { enabled: false, channelId: null, message: "Welcome {user} to **{server}**! You are member **#{memberCount}**." },
    goodbye: { enabled: false, channelId: null, message: "**{username}** has left **{server}**. We now have {memberCount} members." },
    joinRoleIds: [],
    categories: [
      { name: "General Support", description: "Questions and general assistance", emoji: "🎫" },
      { name: "Account Support", description: "Help with your account", emoji: "👤" },
      { name: "Payments", description: "Payment or transaction enquiries", emoji: "💳" },
      { name: "Bug Report", description: "Report a bug or technical issue", emoji: "🐛" },
      { name: "Other", description: "Anything not listed above", emoji: "📩" }
    ]
  },
  tickets: {},
  updatedAt: new Date().toISOString()
});
let db;
try { db = fs.existsSync(DB_PATH) ? JSON.parse(fs.readFileSync(DB_PATH, "utf8")) : defaultDB(); }
catch (e) { console.error("Could not read database; starting a fresh database.", e); db = defaultDB(); }
// Backfill settings when upgrading an existing tickets.json database.
const freshConfig = defaultDB().config;
for (const [key, value] of Object.entries(freshConfig)) {
  if (db.config[key] === undefined) db.config[key] = value;
}
function saveDB() {
  db.updatedAt = new Date().toISOString();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}
saveDB();

// GuildMembers is required for join/leave events and automatic join roles.
// Also enable Server Members Intent in the Discord Developer Portal (Bot page).
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });
const commands = [
  new SlashCommandBuilder().setName("sendticketpanel").setDescription("Send the BloxBank support ticket panel here."),
  new SlashCommandBuilder().setName("ticketconfig").setDescription("Configure the ticket system.")
    .addSubcommandGroup(g => g.setName("roles").setDescription("Manage support roles.")
      .addSubcommand(s => s.setName("add").setDescription("Add a support role.").addRoleOption(o => o.setName("role").setDescription("Role to add").setRequired(true)))
      .addSubcommand(s => s.setName("remove").setDescription("Remove a support role.").addRoleOption(o => o.setName("role").setDescription("Role to remove").setRequired(true)))
      .addSubcommand(s => s.setName("list").setDescription("List support roles.")))
    .addSubcommandGroup(g => g.setName("category").setDescription("Set the parent category for ticket channels.")
      .addSubcommand(s => s.setName("set").setDescription("Set ticket parent category.").addChannelOption(o => o.setName("channel").setDescription("Discord category").addChannelTypes(ChannelType.GuildCategory).setRequired(true)))
      .addSubcommand(s => s.setName("show").setDescription("Show the current ticket category.")))
    .addSubcommandGroup(g => g.setName("database").setDescription("Configure the database mirror channel.")
      .addSubcommand(s => s.setName("set").setDescription("Set database channel.").addChannelOption(o => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true)))
      .addSubcommand(s => s.setName("show").setDescription("Show database channel.")))
    .addSubcommandGroup(g => g.setName("panel").setDescription("Customize the ticket panel.")
      .addSubcommand(s => s.setName("title").setDescription("Set panel title.").addStringOption(o => o.setName("text").setDescription("New title").setMaxLength(256).setRequired(true)))
      .addSubcommand(s => s.setName("description").setDescription("Set panel introduction.").addStringOption(o => o.setName("text").setDescription("New description").setMaxLength(1500).setRequired(true)))
      .addSubcommand(s => s.setName("footer").setDescription("Set panel footer.").addStringOption(o => o.setName("text").setDescription("New footer").setMaxLength(200).setRequired(true))))
    .addSubcommandGroup(g => g.setName("categories").setDescription("Manage dropdown categories.")
      .addSubcommand(s => s.setName("add").setDescription("Add a dropdown category.")
        .addStringOption(o => o.setName("name").setDescription("Category name").setMaxLength(80).setRequired(true))
        .addStringOption(o => o.setName("description").setDescription("Short description").setMaxLength(100).setRequired(true))
        .addStringOption(o => o.setName("emoji").setDescription("Emoji (optional)").setMaxLength(32)))
      .addSubcommand(s => s.setName("remove").setDescription("Remove a dropdown category.").addStringOption(o => o.setName("name").setDescription("Exact category name").setRequired(true)))
      .addSubcommand(s => s.setName("list").setDescription("List dropdown categories."))),
  new SlashCommandBuilder().setName("welcomeconfig").setDescription("Configure welcome messages.")
    .addSubcommand(s => s.setName("enable").setDescription("Enable welcome messages."))
    .addSubcommand(s => s.setName("disable").setDescription("Disable welcome messages."))
    .addSubcommand(s => s.setName("channel").setDescription("Set the welcome message channel.").addChannelOption(o => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true)))
    .addSubcommand(s => s.setName("message").setDescription("Set the welcome message.").addStringOption(o => o.setName("text").setDescription("Use {user}, {username}, {server}, {memberCount}").setMaxLength(1800).setRequired(true)))
    .addSubcommand(s => s.setName("show").setDescription("Show welcome configuration.")),
  new SlashCommandBuilder().setName("goodbyeconfig").setDescription("Configure goodbye messages.")
    .addSubcommand(s => s.setName("enable").setDescription("Enable goodbye messages."))
    .addSubcommand(s => s.setName("disable").setDescription("Disable goodbye messages."))
    .addSubcommand(s => s.setName("channel").setDescription("Set the goodbye message channel.").addChannelOption(o => o.setName("channel").setDescription("Text channel").addChannelTypes(ChannelType.GuildText).setRequired(true)))
    .addSubcommand(s => s.setName("message").setDescription("Set the goodbye message.").addStringOption(o => o.setName("text").setDescription("Use {user}, {username}, {server}, {memberCount}").setMaxLength(1800).setRequired(true)))
    .addSubcommand(s => s.setName("show").setDescription("Show goodbye configuration.")),
  new SlashCommandBuilder().setName("joinrole").setDescription("Configure roles automatically given to new members.")
    .addSubcommand(s => s.setName("add").setDescription("Add an automatic join role.").addRoleOption(o => o.setName("role").setDescription("Role to give new members").setRequired(true)))
    .addSubcommand(s => s.setName("remove").setDescription("Remove an automatic join role.").addRoleOption(o => o.setName("role").setDescription("Role to stop assigning").setRequired(true)))
    .addSubcommand(s => s.setName("list").setDescription("List automatic join roles.")),
  new SlashCommandBuilder().setName("ticket").setDescription("Manage the ticket you are viewing.")
    .addSubcommand(s => s.setName("close").setDescription("Close this ticket."))
    .addSubcommand(s => s.setName("reopen").setDescription("Reopen this ticket (staff only)."))
    .addSubcommand(s => s.setName("claim").setDescription("Claim this ticket (staff only)."))
];
const rest = new REST({ version: "10" }).setToken(TOKEN);

function isAdmin(member) {
  return member.permissions.has(PermissionFlagsBits.Administrator) || OWNER_IDS.includes(member.user.id);
}
function isStaff(member) {
  return isAdmin(member) || db.config.supportRoleIds.some(id => member.roles.cache.has(id));
}
function safeChannelName(s) {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 35) || "support";
}
function panelEmbed() {
  const c = db.config.panel;
  const rules = c.rules.map(x => `• ${x}`).join("\n");
  return new EmbedBuilder()
    .setColor(0x75ed52)
    .setTitle(c.title)
    .setDescription(`${c.description}\n\n**Before opening a ticket:**\n${rules}\n\nOur team will assist you as soon as possible.`)
    .setFooter({ text: c.footer });
}
function panelRows() {
  const options = db.config.categories.slice(0, 25).map((c, i) => ({
    label: c.name.slice(0, 100),
    description: (c.description || "Open a private support ticket").slice(0, 100),
    value: `category_${i}`,
    ...(c.emoji ? { emoji: c.emoji } : {})
  }));
  const menu = new StringSelectMenuBuilder()
    .setCustomId("ticket_category_select")
    .setPlaceholder("Select a ticket category...")
    .addOptions(options);
  return [new ActionRowBuilder().addComponents(menu)];
}
async function ensureDatabaseChannel(guild) {
  let ch = db.config.databaseChannelId && guild.channels.cache.get(db.config.databaseChannelId);
  if (ch) return ch;
  ch = guild.channels.cache.find(c => c.type === ChannelType.GuildText && c.name === DB_CHANNEL_NAME);
  if (!ch) {
    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.EmbedLinks] }
    ];
    for (const roleId of db.config.supportRoleIds) overwrites.push({ id: roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] });
    ch = await guild.channels.create({ name: DB_CHANNEL_NAME, type: ChannelType.GuildText, topic: "Private BloxBank ticket database mirror. Do not delete.", permissionOverwrites: overwrites });
  }
  db.config.databaseChannelId = ch.id;
  saveDB();
  return ch;
}
async function dbPost(guild, event, extra = {}) {
  try {
    const ch = await ensureDatabaseChannel(guild);
    const record = { event, at: new Date().toISOString(), ...extra };
    await ch.send({ content: `**BloxBank database · ${event}**\n\`\`\`json\n${JSON.stringify(record, null, 2).slice(0, 1700)}\n\`\`\`` });
    if (event === "snapshot") {
      const snapshot = JSON.stringify(db, null, 2);
      for (let i = 0; i < snapshot.length; i += 1700) {
        await ch.send({ content: `\`\`\`json\n${snapshot.slice(i, i + 1700)}\n\`\`\`` });
      }
    }
  } catch (e) { console.error("Database channel write failed:", e.message); }
}
async function sendSnapshot(guild) {
  await dbPost(guild, "snapshot", { note: "Current database snapshot follows." });
}
function ticketFromChannel(channel) {
  return db.tickets[channel.id] || null;
}
function ticketControls(ticket) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("ticket_claim").setLabel("Claim").setStyle(ButtonStyle.Primary).setEmoji("🙋"),
    new ButtonBuilder().setCustomId("ticket_close").setLabel("Close Ticket").setStyle(ButtonStyle.Danger).setEmoji("🔒"),
    new ButtonBuilder().setCustomId("ticket_reopen").setLabel("Reopen").setStyle(ButtonStyle.Success).setEmoji("🔓")
  );
  if (ticket?.status === "closed") row.components[1].setDisabled(true);
  else row.components[2].setDisabled(true);
  return [row];
}
async function createTicket(interaction, category) {
  const guild = interaction.guild;
  const existing = Object.values(db.tickets).find(t => t.guildId === guild.id && t.userId === interaction.user.id && t.status === "open");
  if (existing) {
    const ch = guild.channels.cache.get(existing.channelId);
    return interaction.reply({ content: `You already have an open ticket: ${ch || `#${existing.channelName}`}`, ephemeral: true });
  }
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    { id: client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageMessages] }
  ];
  for (const roleId of db.config.supportRoleIds) overwrites.push({ id: roleId, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages] });
  const channel = await guild.channels.create({
    name: `${safeChannelName(category)}-${safeChannelName(interaction.user.username)}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent: db.config.ticketCategoryId || undefined,
    topic: `BloxBank ticket | user:${interaction.user.id} | category:${category}`,
    permissionOverwrites: overwrites
  });
  const ticket = {
    channelId: channel.id, channelName: channel.name, guildId: guild.id,
    userId: interaction.user.id, username: interaction.user.username,
    category, status: "open", claimedBy: null,
    createdAt: new Date().toISOString(), closedAt: null
  };
  db.tickets[channel.id] = ticket;
  saveDB();
  const embed = new EmbedBuilder().setColor(0x75ed52).setTitle("🎟️ BloxBank™ | Support Ticket")
    .setDescription(`Hello ${interaction.user}, welcome to your private support ticket.\n\n**Category**\n${category}\n\nPlease describe your issue clearly. A member of our team will assist you as soon as possible.\n\n**Security reminder:** Never share passwords, authentication codes, or full payment credentials.`)
    .addFields({ name: "Ticket owner", value: `${interaction.user}`, inline: true }, { name: "Status", value: "🟢 Open", inline: true })
    .setFooter({ text: "BloxBank™ · Dedicated Support" }).setTimestamp();
  const mentions = db.config.supportRoleIds.map(id => `<@&${id}>`).join(" ");
  await channel.send({ content: `${interaction.user} ${mentions}`.trim(), embeds: [embed], components: ticketControls(ticket), allowedMentions: { users: [interaction.user.id], roles: db.config.supportRoleIds } });
  await dbPost(guild, "ticket_created", ticket);
  await interaction.reply({ content: `Your private ticket has been created: ${channel}`, ephemeral: true });
}

function renderMemberMessage(template, member) {
  return String(template || "")
    .replaceAll("{user}", `<@${member.id}>`)
    .replaceAll("{username}", member.user.username)
    .replaceAll("{server}", member.guild.name)
    .replaceAll("{memberCount}", String(member.guild.memberCount));
}

client.on("guildMemberAdd", async member => {
  const cfg = db.config;
  for (const roleId of (cfg.joinRoleIds || [])) {
    const role = member.guild.roles.cache.get(roleId);
    if (!role) continue;
    try { await member.roles.add(role, "Configured BloxBank automatic join role"); }
    catch (error) { console.error(`Could not assign join role ${roleId}:`, error.message); }
  }
  if (cfg.welcome?.enabled && cfg.welcome.channelId) {
    const channel = member.guild.channels.cache.get(cfg.welcome.channelId);
    if (channel?.isTextBased()) {
      try {
        await channel.send({ content: renderMemberMessage(cfg.welcome.message, member), allowedMentions: { users: [member.id] } });
      } catch (error) { console.error("Welcome message failed:", error.message); }
    }
  }
  await dbPost(member.guild, "member_joined", { userId: member.id, username: member.user.username, assignedJoinRoles: cfg.joinRoleIds || [] });
});

client.on("guildMemberRemove", async member => {
  const cfg = db.config;
  if (cfg.goodbye?.enabled && cfg.goodbye.channelId) {
    const channel = member.guild.channels.cache.get(cfg.goodbye.channelId);
    if (channel?.isTextBased()) {
      try {
        await channel.send({ content: renderMemberMessage(cfg.goodbye.message, member), allowedMentions: { parse: [] } });
      } catch (error) { console.error("Goodbye message failed:", error.message); }
    }
  }
  await dbPost(member.guild, "member_left", { userId: member.id, username: member.user.username });
});

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag}`);
  try {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: commands.map(c => c.toJSON()) });
    console.log("Guild slash commands registered.");
    const guild = await client.guilds.fetch(GUILD_ID);
    await ensureDatabaseChannel(guild);
    await sendSnapshot(guild);
  } catch (e) { console.error("Startup setup error:", e); }
});

client.on("interactionCreate", async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "sendticketpanel") {
        if (!isAdmin(interaction.member)) return interaction.reply({ content: "Only server administrators can send the ticket panel.", ephemeral: true });
        await interaction.channel.send({ embeds: [panelEmbed()], components: panelRows() });
        return interaction.reply({ content: "BloxBank ticket panel sent.", ephemeral: true });
      }
      if (["welcomeconfig", "goodbyeconfig", "joinrole"].includes(interaction.commandName)) {
        if (!isAdmin(interaction.member)) return interaction.reply({ content: "You need Administrator permission to configure this feature.", ephemeral: true });
        const sub = interaction.options.getSubcommand();
        let message = "Configuration updated.";
        if (interaction.commandName === "joinrole") {
          const role = interaction.options.getRole("role");
          if (sub === "add") {
            if (!db.config.joinRoleIds.includes(role.id)) db.config.joinRoleIds.push(role.id);
            message = `New members will be given ${role}. Make sure the bot's role is higher than this role and it has Manage Roles.`;
          } else if (sub === "remove") {
            db.config.joinRoleIds = db.config.joinRoleIds.filter(id => id !== role.id);
            message = `Removed ${role} from automatic join roles.`;
          } else {
            message = db.config.joinRoleIds.map(id => `<@&${id}>`).join(", ") || "No automatic join roles configured.";
          }
        } else {
          const key = interaction.commandName === "welcomeconfig" ? "welcome" : "goodbye";
          const cfg = db.config[key];
          if (sub === "enable") { cfg.enabled = true; message = `${key === "welcome" ? "Welcome" : "Goodbye"} messages enabled.`; }
          else if (sub === "disable") { cfg.enabled = false; message = `${key === "welcome" ? "Welcome" : "Goodbye"} messages disabled.`; }
          else if (sub === "channel") { cfg.channelId = interaction.options.getChannel("channel").id; message = `${key === "welcome" ? "Welcome" : "Goodbye"} channel set to <#${cfg.channelId}>.`; }
          else if (sub === "message") { cfg.message = interaction.options.getString("text"); message = `Message updated. Placeholders: {user}, {username}, {server}, {memberCount}.`; }
          else { message = `Enabled: **${cfg.enabled}**\nChannel: ${cfg.channelId ? `<#${cfg.channelId}>` : "Not set"}\nMessage: ${cfg.message}`; }
        }
        saveDB();
        await interaction.reply({ content: message, ephemeral: true });
        await dbPost(interaction.guild, "member_features_config_updated", { command: interaction.commandName, sub, by: interaction.user.id, config: { welcome: db.config.welcome, goodbye: db.config.goodbye, joinRoleIds: db.config.joinRoleIds } });
        return;
      }
      if (interaction.commandName === "ticketconfig") {
        if (!isAdmin(interaction.member)) return interaction.reply({ content: "You need Administrator permission to configure tickets.", ephemeral: true });
        const group = interaction.options.getSubcommandGroup();
        const sub = interaction.options.getSubcommand();
        let message = "Configuration updated.";
        if (group === "roles") {
          const role = interaction.options.getRole("role");
          if (sub === "add" && !db.config.supportRoleIds.includes(role.id)) db.config.supportRoleIds.push(role.id);
          if (sub === "remove") db.config.supportRoleIds = db.config.supportRoleIds.filter(id => id !== role.id);
          message = sub === "list" ? (db.config.supportRoleIds.map(id => `<@&${id}>`).join(", ") || "No support roles configured.") : `Support roles ${sub === "add" ? "updated" : "updated"}.`;
        } else if (group === "category") {
          if (sub === "set") db.config.ticketCategoryId = interaction.options.getChannel("channel").id;
          message = sub === "show" ? (db.config.ticketCategoryId ? `<#${db.config.ticketCategoryId}>` : "No parent category set.") : "Ticket parent category updated.";
        } else if (group === "database") {
          if (sub === "set") db.config.databaseChannelId = interaction.options.getChannel("channel").id;
          message = sub === "show" ? (db.config.databaseChannelId ? `<#${db.config.databaseChannelId}>` : "Database channel will be created automatically.") : "Database channel updated.";
        } else if (group === "panel") {
          const text = interaction.options.getString("text");
          db.config.panel[sub] = text;
          message = `Panel ${sub} updated. Run /sendticketpanel again to post the updated panel.`;
        } else if (group === "categories") {
          if (sub === "add") {
            if (db.config.categories.length >= 25) return interaction.reply({ content: "Discord dropdowns support a maximum of 25 categories.", ephemeral: true });
            const name = interaction.options.getString("name");
            if (db.config.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) return interaction.reply({ content: "That category already exists.", ephemeral: true });
            db.config.categories.push({ name, description: interaction.options.getString("description"), emoji: interaction.options.getString("emoji") || "🎫" });
          } else if (sub === "remove") {
            const name = interaction.options.getString("name");
            const before = db.config.categories.length;
            db.config.categories = db.config.categories.filter(c => c.name.toLowerCase() !== name.toLowerCase());
            if (before === db.config.categories.length) return interaction.reply({ content: "Category not found. Use /ticketconfig categories list.", ephemeral: true });
          }
          message = sub === "list" ? db.config.categories.map(c => `${c.emoji || "🎫"} **${c.name}** — ${c.description}`).join("\n") : "Ticket categories updated. Run /sendticketpanel again to post the updated panel.";
        }
        saveDB();
        await interaction.reply({ content: message, ephemeral: true });
        await dbPost(interaction.guild, "configuration_updated", { group, sub, by: interaction.user.id, config: db.config });
        return;
      }
      if (interaction.commandName === "ticket") {
        const ticket = ticketFromChannel(interaction.channel);
        if (!ticket) return interaction.reply({ content: "This command can only be used inside a ticket channel.", ephemeral: true });
        const sub = interaction.options.getSubcommand();
        if (sub === "close") {
          if (interaction.user.id !== ticket.userId && !isStaff(interaction.member)) return interaction.reply({ content: "Only the ticket owner or support staff can close this ticket.", ephemeral: true });
          ticket.status = "closed"; ticket.closedAt = new Date().toISOString(); saveDB();
          await interaction.channel.permissionOverwrites.edit(ticket.userId, { SendMessages: false });
          await interaction.reply("🔒 This ticket has been closed. Staff can reopen it if needed.");
          await dbPost(interaction.guild, "ticket_closed", { channelId: ticket.channelId, by: interaction.user.id });
        } else if (sub === "reopen" || sub === "claim") {
          if (!isStaff(interaction.member)) return interaction.reply({ content: "Only configured support staff can do that.", ephemeral: true });
          if (sub === "reopen") {
            ticket.status = "open"; ticket.closedAt = null; await interaction.channel.permissionOverwrites.edit(ticket.userId, { SendMessages: true });
          } else ticket.claimedBy = interaction.user.id;
          saveDB();
          await interaction.reply(sub === "reopen" ? "🔓 Ticket reopened." : `🙋 Ticket claimed by ${interaction.user}.`);
          await dbPost(interaction.guild, sub === "reopen" ? "ticket_reopened" : "ticket_claimed", { channelId: ticket.channelId, by: interaction.user.id });
        }
      }
    } else if (interaction.isStringSelectMenu() && interaction.customId === "ticket_category_select") {
      const index = Number(interaction.values[0].replace("category_", ""));
      const category = db.config.categories[index];
      if (!category) return interaction.reply({ content: "That category is no longer available. Please use the latest panel.", ephemeral: true });
      await createTicket(interaction, category.name);
    } else if (interaction.isButton()) {
      const ticket = ticketFromChannel(interaction.channel);
      if (!ticket) return interaction.reply({ content: "This channel is not registered as a ticket.", ephemeral: true });
      if (interaction.customId === "ticket_close") {
        if (interaction.user.id !== ticket.userId && !isStaff(interaction.member)) return interaction.reply({ content: "Only the ticket owner or support staff can close this ticket.", ephemeral: true });
        ticket.status = "closed"; ticket.closedAt = new Date().toISOString(); saveDB();
        await interaction.channel.permissionOverwrites.edit(ticket.userId, { SendMessages: false });
        await interaction.reply("🔒 Ticket closed. Staff can reopen it with `/ticket reopen`.");
        await dbPost(interaction.guild, "ticket_closed", { channelId: ticket.channelId, by: interaction.user.id });
      } else if (interaction.customId === "ticket_claim") {
        if (!isStaff(interaction.member)) return interaction.reply({ content: "Only support staff can claim tickets.", ephemeral: true });
        ticket.claimedBy = interaction.user.id; saveDB();
        await interaction.reply(`🙋 ${interaction.user} claimed this ticket.`);
        await dbPost(interaction.guild, "ticket_claimed", { channelId: ticket.channelId, by: interaction.user.id });
      } else if (interaction.customId === "ticket_reopen") {
        if (!isStaff(interaction.member)) return interaction.reply({ content: "Only support staff can reopen tickets.", ephemeral: true });
        ticket.status = "open"; ticket.closedAt = null; saveDB();
        await interaction.channel.permissionOverwrites.edit(ticket.userId, { SendMessages: true });
        await interaction.reply("🔓 Ticket reopened.");
        await dbPost(interaction.guild, "ticket_reopened", { channelId: ticket.channelId, by: interaction.user.id });
      }
    }
  } catch (error) {
    console.error("Interaction error:", error);
    const payload = { content: "Something went wrong while handling that action. Please try again or contact staff.", ephemeral: true };
    if (interaction.deferred || interaction.replied) await interaction.followUp(payload).catch(() => {});
    else await interaction.reply(payload).catch(() => {});
  }
});

const app = express();
app.get("/", (_req, res) => res.status(200).send("BloxBank Ticket Bot is running."));
app.get("/health", (_req, res) => res.status(200).json({ status: "ok", discordReady: client.isReady() }));
const port = Number(process.env.PORT || 10000);
app.listen(port, "0.0.0.0", () => console.log(`Health server listening on ${port}`));
client.login(TOKEN);
