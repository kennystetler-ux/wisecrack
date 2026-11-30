# Wisecrack!

Live at **https://wisecrack.kennystetler.com** (TV: `/tv`, prompts: `/admin`).
See [TESTING.md](TESTING.md) for a 4-phone living-room test.

A family party game for a TV and phones, with a **Stage show** mode for a big room:
2-4 players on stage (they sign up at a private link the host shares, `/stageplayers`), and
everyone else votes from their phones (scan the QR, no name needed).

A family party game for a TV and phones. Everyone answers silly prompts on their
phone; the TV shows two answers at a time and everyone else votes for the funnier one.

- TV: open `/tv` on a laptop connected to the TV.
- Phones: go to the site, type the 4-letter room code and a name.

```bash
npm install
npm run dev        # http://127.0.0.1:8787/tv and http://127.0.0.1:8787/
npm run bots -- 6  # in a second terminal, to fill a room with bots
```

## Prompts

Prompts live in a Cloudflare D1 database. Manage them at `/admin` (password: the
`ADMIN_PASSWORD` secret): add, edit, switch off, delete, download, or import a CSV with
a header row: `prompt` (or `text`) and `round` (1, 2 or final) are required; `tier`
(all ages or 10+) and `active` (yes or no) are optional.
