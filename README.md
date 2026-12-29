# BloxBank Ticket Bot

A Discord.js v14 ticket bot styled after the supplied BloxBank Support Centre screenshot.

## Features
- `/sendticketpanel` posts the BloxBank-style support panel with a category dropdown.
- Category selection opens a private ticket channel and a short intake modal.
- Ticket channels are private to the opener, configured support roles, and staff.
- Ticket controls: **Claim**, **Close**, and **Reopen** (reopen is available to staff).
- Slash commands configure support roles, ticket category, log/database channel, panel text, and ticket categories.
- JSON database snapshots and event records are posted to a dedicated Discord channel.
- Local JSON persistence in `data/tickets.json` is used as the live source of truth; the Discord channel is a human-readable backup/audit mirror.

## Deploy to Render

1. Create a Discord application at https://discord.com/developers/applications.
2. Add a bot, copy its token, and enable **Server Members Intent** only if you later extend the bot to need it (this project does not require it).
3. Invite it with scopes `bot` and `applications.commands`. Permissions: Manage Channels, View Channels, Send Messages, Embed Links, Read Message History, Manage Messages, and Use Application Commands.
4. Push this folder to a GitHub repository.
5. In Render, create a **New Web Service**, connect the repository, and use the included `render.yaml` (or set Build Command `npm install`, Start Command `npm start`).
6. Add environment variables: `DISCORD_TOKEN`, `CLIENT_ID`, and `GUILD_ID`. `GUILD_ID` makes slash commands register immediately in that server.
7. Deploy and check the Render logs.

### Important Render free-plan note
Render free web services can spin down after inactivity. This app exposes a small HTTP health endpoint so Render can start it as a web service, but a sleeping service cannot maintain a Discord Gateway connection. For reliable 24/7 ticket handling, use a paid always-on service or another host that supports always-on Node.js workers. Do not rely on a pinger as a guarantee.

## Slash commands

- `/sendticketpanel` — send the support panel in the current channel.
- `/ticketconfig roles add|remove|list` — configure support roles.
- `/ticketconfig category set|show` — set the parent category for ticket channels.
- `/ticketconfig database set|show` — choose the channel used for database snapshots and logs.
- `/ticketconfig panel title|description|footer` — customize panel wording.
- `/ticketconfig categories add|remove|list` — manage dropdown categories.
- `/ticket close` — close the current ticket.
- `/ticket reopen` — reopen a closed ticket.
- `/ticket claim` — claim the current ticket.

Commands that change configuration are restricted to server administrators (and optional IDs in `BOT_OWNER_IDS`). Ticket controls are restricted to the ticket opener or configured support roles as appropriate.

## Database channel design

The bot creates a private-to-staff text channel named `ticket-database` if one is not configured. It posts:
- a compact JSON snapshot of current configuration and ticket records;
- ticket lifecycle events (created, claimed, closed, reopened);
- snapshots are split into safe-sized code blocks if needed.

The JSON file in `data/tickets.json` is still the primary persistence layer. Discord channel history is a backup/audit mirror, not a transactional database. Keep the channel private and do not delete it if you want to retain the audit trail.

## Local development

```bash
cp .env.example .env
npm install
npm start
```

Never commit `.env` or share your bot token. If it is exposed, reset it in the Discord Developer Portal immediately.

## Welcome, goodbye, and automatic join roles

Enable **Server Members Intent** in Discord Developer Portal → your application → Bot → Privileged Gateway Intents. The bot also needs **Manage Roles**, and its highest role must be above every role it assigns.

- `/welcomeconfig channel` — choose the welcome channel
- `/welcomeconfig message` — customize the welcome text
- `/welcomeconfig enable` / `/welcomeconfig disable`
- `/welcomeconfig show`
- `/goodbyeconfig channel` — choose the goodbye channel
- `/goodbyeconfig message` — customize the goodbye text
- `/goodbyeconfig enable` / `/goodbyeconfig disable`
- `/goodbyeconfig show`
- `/joinrole add` / `/joinrole remove` / `/joinrole list`

Message placeholders: `{user}` (mention), `{username}`, `{server}`, and `{memberCount}`.
