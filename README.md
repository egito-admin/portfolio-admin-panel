# Portfolio admin

The admin panel of [roger-egito.github.io](https://roger-egito.github.io): edit the games,
their order, the colors and the site's text without touching code, then commit everything
to the portfolio's `draft` branch in one go.

Sign-in is Google through the Supabase project shared with Wander, but portfolio roles live
in their own table (`portfolio_members`, in [egito-backend](https://github.com/Roger-Egito/egito-backend)),
so a Wander admin has no say here, and the other way round. The page shows Google's own
button, so each address it runs at has to be in the Google client's Authorized JavaScript
origins (for a local run, both `http://localhost` and `http://localhost:5173`).

It lives at [egito-admin.github.io/portfolio-admin-panel](https://egito-admin.github.io/portfolio-admin-panel/),
on purpose not under roger-egito.github.io. Browsers keep each origin's storage apart, so
nothing running on the portfolio or on Wander can read the panel's sign-in.
`roger-egito.github.io/admin/` redirects here.

## Deploying

Every push to `main` type checks, tests, builds and publishes to GitHub Pages
(`.github/workflows/deploy.yml`). Pages has to be set to "GitHub Actions" in the repository's
settings once. Supabase Auth's redirect URLs need `https://egito-admin.github.io/portfolio-admin-panel/**`,
and the portfolio Edge Function only answers browsers from `https://egito-admin.github.io`
and `http://localhost:5173`.

## Running it

Node 24 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # the .mdx reader and writer, against every game page next door
npm run build      # type check, then dist/
```

The panel reads the site's tags and write-up styles (`/editor-schema.json` and `/article.css`)
from a built portfolio, since the site's build generates them (`src/content/siteAssets.ts`):

- **Deployed:** from the draft's last successful build. The portfolio's `checks.yml` leaves
  them on its `panel-assets` branch, and the portfolio function sends them with the content.
  After a commit, the draft takes about a minute to build, and a bar at the top says so until
  the new ones are in.
- **Locally:** from the portfolio's dev server, so a tag or a style changed on your machine
  shows before it's pushed. Start the portfolio on its draft branch first:

```bash
cd ../roger-egito.github.io
git checkout draft
git pull
npm run dev        # http://localhost:4321, which .env.development points at
```

## How saving works

1. **Edits save themselves** to a shared list of changes in the database a moment after
   you stop typing. Closing the tab loses nothing, and everyone with access sees the same
   list.
2. **Commit to draft** (Changes page) sends the ticked changes to the `draft` branch as one
   commit, through the portfolio Edge Function, which holds the GitHub token. A click on a
   card or one of its files compares it before and after. A game's files are ticked together, and a new or deleted game goes
   with the game list, so a commit of only some changes still builds. GitHub then builds
   the site on that commit and the Changes page shows whether it passed.
3. **Looking at it:** pull `draft` and run `npm run dev` in the portfolio.

Nothing here touches `main` or the live site.

## What each role sees

| Role | Games | Site (colors, info, CVs, background) | People |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Manages admins, moderators, editors |
| Admin | Yes | Yes | Manages moderators, editors |
| Moderator | Yes | No | Manages editors |
| Editor | Yes | No | No |

The database enforces all of it. The panel only hides what would be refused.

## How a page is edited

A game's write-up is one text box holding the page as the file has it: Markdown, a
`<Work section="...">` tag around each section, and a `<Media ...>` tag for each picture or
clip, wrapping the text that sits beside it. Moving a picture is cutting its tag and
pasting it somewhere else.

- The box is CodeMirror, with the tags and Markdown highlighted and problems underlined.
- The toolbar adds formatting, a section around the selected text, or a picture with the
  selected text beside it, so nobody types a tag from memory.
- The text and the preview follow each other: a click in the text scrolls the preview to
  that part and blinks it, and a click in the preview puts the cursor where it landed.
- A click on a picture's tag, or on the picture in the preview, opens its settings in a
  popover next to the picture: the file, the side (Left, Right, Alone), the description
  and the caption. A section's heading does the same for which section it is. The popover
  floats over the page, so nothing moves, and Ctrl+Z takes its changes back.
- On a phone, the text and the preview are tabs. The text never opens anything by itself
  there, and pictures and sections are changed by tapping them in the preview, which opens
  their settings along the bottom of the screen.
- `src/content/body.ts` checks the tags against the rules the site's components set.
  Problems show under the box with their line, and Commit waits until the red ones are
  fixed. The tests run that check on every game page, so it never refuses a page the site
  builds.
- The preview beside the box is drawn by the site's own stylesheet at a desktop page width
  and scaled to fit, with a Phone switch for the stacked layout.
