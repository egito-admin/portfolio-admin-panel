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
   list. When someone else saved the same file in between, both edits go in
   (`src/saving.ts`, `src/content/merge.ts`): field by field, paragraph by paragraph, word by
   word, then letter by letter. A paragraph is only kept both ways when both rewrote the very
   same letters, a setting both changed keeps the last one saved, and the panel says which to
   look at. Approving names the version that was on the screen, so a change saved meanwhile is
   never approved unseen.
2. **Going live** (Changes page): approved cards move there, the ticked ones, and one Publish makes
   them live. Every kind of card goes through the same steps (`src/useMoves.ts`). For the site,
   moving there sends the changes to the `draft` branch as one commit, through the portfolio Edge Function, which holds the GitHub token. A click on a
   card or one of its files compares it before and after, and Edit opens it where it's edited (`editPath` in
   `src/content/cardRoute.ts`). "See in Changes" in the game and CV editors is the way back
   (`src/ui/ChangesButton.tsx`). Every comparison has "What changed", a list of its changes that
   goes to the one that's clicked (`src/ui/ChangeList.tsx`). A game's files are ticked together, and a new or deleted game goes
   with the game list, so a commit of only some changes still builds. GitHub then builds
   the site on that commit, the Changes page shows whether it passed, and publishing merges it into
   `main`. A CV, a letter, a layout or a file of the context never leaves the database, so
   publishing one only makes it the version the next edits are compared with, or that Claude reads.
   A commit with a private name from "Words to avoid" in it is refused, since `draft` is
   public. The editor and the cards point out those names before that, and the words that
   companies leave out of what's said about them (`src/ui/WordNotice.tsx`). The function looks
   for them, so Moderators and Editors don't get to see the lists. Which companies those are,
   and their words, are picked in the panel (`src/ui/WordsToAvoid.tsx`) and kept in the database.
3. **Looking at it:** pull `draft` and run `npm run dev` in the portfolio.

Nothing here touches `main` or the live site until Publish.

## What each role sees

| Role | Games | Site (colors, info, CVs, background) | CV library | Jobs | Context | People |
| --- | --- | --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes | Edits, approves and publishes | Manages admins, moderators, editors |
| Admin | Yes | Yes | Yes | Yes | Reads and proposes | Manages moderators, editors |
| Moderator | Yes | No | No | No | No | Manages editors |
| Editor | Yes | No | No | No | No | No |

The database enforces all of it. The panel only hides what would be refused. Only the Owner sees people's
email addresses.

Everyone picks their own icon and color in the account menu (`src/ui/IconDialog.tsx`,
`src/ui/Avatar.tsx`). Hovering someone's picture shows who they are and whether they're online, or when
they last were (`src/ui/Person.tsx`). The Media page's Storage tab shows the Owner and Admins every file on
GitHub and in Supabase, and what it takes up (`src/content/storage.ts`).

## How pages stay up to date

Every open panel listens to one private Realtime channel, `posts` (`src/channel.ts`), and no page
needs a refresh. The database says there what changed: a saved edit (`change`), or only a name, like
`people` or `words`, for the pages that show those to read them again (`useNews` in `src/news.ts`).
A saved edit comes with its letters, so the others put it in without reading the file. Being on that
channel is also what makes someone online (`src/people.ts`). While the channel is down, pages look
for news themselves every 10 to 30 seconds.

A new page that shows shared data needs a `useNews` for it, and its table a trigger in egito-backend.

## The job search

The Jobs page (`src/ui/JobsPage.tsx`) has a view for each of its parts, with an address of its own
(`#/jobs/studios`). What's used most is in sight, and the rest is in the `⋯` menu, like in the top bar.

The jobs are in piles: new, favorites, rejected, and the ones that didn't match
(`src/ui/JobPiles.tsx`). A favorite leaves New, and everyone who works on the jobs shares them. The stars
are how well Claude said a job fits. The ones that didn't match are thousands, so the database searches and counts them (`src/jobs/useMisses.ts`).
The search and Claude say how serious each obstacle is, which is its color (`src/ui/Obstacles.tsx`).
A row only has what decides whether to open the job: its title, company, category, stars, obstacles,
where it is, whether it's remote, and when it was posted, last edited and found. Pointing at the place says what time it is
there (`src/jobs/places.ts`, which gives no answer for a place that could be in several zones). The post,
who posted it, the sources and the pay are in its window (`src/ui/JobDetails.tsx`). Its categories are
the ones of Documents, and the other filters are in `src/jobs/filters.ts`. Rejecting one asks why, and it
can come back.

"Add job" (`src/ui/JobForm.tsx`) takes the facts by hand, or a link, a text or a screenshot of the post for
Claude to read. Its boxes ask Claude to rate the job and to draft a CV, a letter, an email, a direct message or the form's answers for it, tied to the
job. "Edit" in a job's window works the same way. A reason written with an edit by hand is kept
(`job_reasons` in egito-backend) and changes nothing by itself: Claude proposes rules from the reasons, and a
rule counts once it's approved in Changes.

The lists here and in Documents are the same table (`src/ui/ListTable.tsx`), which sorts by any column and
turns into cards on a phone. There, what's over a list is the search, one button with the filters and the
order, and a `⋯` menu with the rest (`src/ui/ListTools.tsx`). Each filter that's on shows as a bubble.

A job is an application from when its drafts are ready, and moves to the Applications view
(`src/ui/JobTracker.tsx`): what to do next on top, then all of them as a list or a board. The stages are in
`src/jobs/stages.ts`, and what's due and what happened are worked out in `src/jobs/track.ts`. An application
has a window of its own (`src/ui/JobWindow.tsx`), with who to write to and what to tell them. A line of its history about
a changed text opens the text before and after (`src/jobs/changes.ts`, `src/ui/JobChangePage.tsx`). Nothing is sent
from there: a person copies the message. The Owner also sees who helped and marks who was paid
(`src/ui/JobPay.tsx`), and a helper only sees their own part. `src/ui/JobImport.tsx` brings in the old
spreadsheet, which `src/jobs/sheet.ts` reads in the browser.

The other views are the settings: the studios whose job boards are read every 10 minutes
(`src/ui/JobStudios.tsx`), and the filter their new jobs go through (`src/ui/JobFilter.tsx`). The reading
is the `discover` function in egito-backend. A studio is added by the address of its job board, or of one
of its jobs (`src/jobs/search.ts`). What's on these lists is private, so it's only in the database.

Each source has a first and a last run, in its own settings (`src/ui/JobTimes.tsx`), and "Search now",
which `Search all now` in the `⋯` menu does for all of them. The Quiet time view sets when none is read.
The times are Brazil's, and `src/jobs/times.ts` has their rules for the page. The database has the same
ones, picks the random minutes and tells when the next read of each is. Sources read as often as each other
share their times. Admins only get the studios' part.

New jobs that Claude gives 4 or 5 stars go out by email. The Alerts view, which only the Owner sees, has the
Claude task that rates them, who gets the emails and the Google account that sends them. The Services view, also only for the Owner, turns
job sites on and off, and has the keys and the limits of the services that sell job posts. egito-backend's README says how to set them up.

The Analytics page has a tab for each report, and each one reads only its own data: the site's visits
(`#/analytics`) and the job search (`#/analytics/jobs`, `src/jobs/report.ts`). The job one counts what
was found, matched, applied to and rejected, by whom, and puts the sources side by side. The counting is
in `src/jobs/stats.ts`. The two share their charts and menus (`src/analytics`), and nothing else.

## The career context

The Context page (`src/ui/ContextPage.tsx`) has the files Claude reads before it writes about
my work. A change to one waits on the Changes page like any other (`src/ui/ProposalCard.tsx`), and
only the Owner approves and publishes it. The file stays as it was until then. The files are in folders, which
come from their paths (`src/content/contextFiles.ts`), and each one opens in an editor of its own
(`src/ui/ContextEditor.tsx`): the text beside its preview, saved as it's typed (`src/contextText.ts`), with
comments, everyone's cursors, Claude and the version history, like the game editor. It shares its hooks with it
(`src/ui/useCursors.ts`, `src/ui/usePostComments.ts`, `src/ui/codeMarks.ts`). An edit stays in Editing until
someone says it's ready for review. There's no Visual mode, since that one only knows what a game's page can have, and
these files have tables and numbered lists. Claude reaches the same files through a connector, set up in
[egito-backend](https://github.com/Roger-Egito/egito-backend)'s README. Someone who adds it to
their Claude account lands here to allow it (`src/ui/ConnectPage.tsx`).

## After a release

A tab that's already open keeps running the panel it was opened with. Each build writes its time
in the page (`vite.config.ts`), and an open tab looks for a newer one every 10 minutes and when
someone comes back to it, then offers to reload (`src/ui/UpdateNotice.tsx`).

## Edit with Claude

The CV, layout and game editors have a button that asks Claude for a change, for the Owner and Admins
(`src/ui/ClaudeButton.tsx`). It's written in a box over the page, so the text and the preview stay
in use behind it. The box is dragged by its header and resized from its edges, and this browser
keeps where it was left (`src/ui/useFloating.tsx`). It saves the request in the database, and the
person sends Claude, in their own account, a message that only has the request's id. The panel
never runs Claude by itself: nothing starts until that person sends the message.

A change can also be asked for in any chat with Claude, with nothing pressed here first. It says
"asked in a chat", and the rest is the same.

- **Asking for an OK:** deleting something or changing a layout that CVs use waits for someone to press
  Allow when it's asked for in a chat. So does everything asked for right after Claude worked on a job.
  It's a card at the top of Editing, and it's on the request's page too (`src/ui/ClaudeHolds.tsx`).
- **Connecting:** someone who hasn't connected yet gets "Connect Claude" there instead, which
  opens Claude's own form filled in. It needs `CLAUDE_CLIENT_ID` in `src/config.ts`. The account
  menu connects and disconnects it too.
- **Where it opens:** the box copies the message, or opens it in the desktop app or on claude.ai.
  Which of the two is a choice kept with the person's account (`portfolio_members.claude_app`).
  Phones get claude.ai, since no link opens a chat in the phone app.
- **Attachments:** images and text files go in the request itself, and Claude opens each through the
  connector. An image is made smaller to fit in one answer (`src/attachments.ts`). The full one goes
  along too, at the size the site uses, so Claude can add it to the portfolio's media. A file the
  portfolio already has goes as a reference: its path as a `<Media>` tag takes it, and a small copy
  to look at if it's a picture (`src/ui/MediaChooser.tsx`). MP4 clips go along whole, and Claude can add them
  too, without watching them. A request that started in a chat gets its files on its own page. A link can only
  fill in Claude's message, so a PDF, the model and the effort are picked in Claude, before sending.
- **While it works:** the text is locked for everyone, from when Claude opens the request until it
  finishes, someone presses Stop, or it's silent for 5 minutes. It can still be read and copied.
  Claude saves each piece straight to the database, so the open editor shows it like anyone else's
  edit, with Claude's cursor. A notice says who asked and for what, and has Stop
  (`src/ui/ClaudeBar.tsx`).
- **If it stops halfway** (its limit, a closed chat): nothing tells the panel, so silence is the
  sign. After 2 minutes the notice points to Stop, and after 5 the text unlocks and it shows as
  "Interrupted", with what Claude wrote was left to do and a Continue button. Each save is whole, so
  what's there stays. Continuing uses the same request, in any chat. A request that Claude never
  opened says so after 15 minutes, for a day.
- **Its answer** is at the top of what it's about, until the person closes it
  (`src/ui/ClaudeAnswer.tsx`). On the Changes page it's a few lines on the card of what it's about,
  and opens whole from there (`src/content/claudeCards.ts`, `src/ui/ClaudeCards.tsx`). It's done, partly done, blocked or a question, and the last two
  have a reply box right there. It folds, and its height is dragged from its bottom edge. "Past messages"
  (`src/ui/ClaudePast.tsx`) has the ones from before about the same thing.
- **What it did:** every action is listed with its answer, and in "Claude's history" on the Changes
  page (`src/ui/ClaudeActions.tsx`). Each one, or the whole request, can be reverted
  (`src/useRevert.tsx`). All of it is on the card of what it changed, a new name or a
  deletion too, and goes through the same steps as everything else on the board. If someone changed the item since, that's shown first
  and never written over without a yes.
- **`#/claude/<id>`** compares each text with and without what Claude changed (`undoClaude` in
  `src/content/claude.ts`, `src/ui/ClaudePage.tsx`). A request that changed one document opens that document's
  card instead (`src/ui/useChangesPath.ts`).
- **Checks:** an open panel draws each CV Claude saves and tells it the page count and the errors
  (`src/useClaudeChecks.ts`). It also makes the CV PDFs Claude asks for and puts them in review, and the
  smaller copies of big pictures (`src/useClaudeErrands.ts`).
- **Jobs:** what Claude wants to change about a job is a card in review (`src/ui/JobProposals.tsx`). The
  Jobs page shows it as if it was done, marked as waiting (`src/jobs/proposals.ts`), and it's only final
  once it's approved. A new job is the exception: it goes right to the list, so what Claude writes for it has a job to be tied to.
- **Stars for many jobs** (`src/ui/JobRatings.tsx`) are one card, to approve all at once. "Rate ★ with
  Claude" on the Jobs page (`src/ui/RateJobs.tsx`) asks for them, in the same box as an edit (`src/ui/ClaudeFrame.tsx`).
- **An application** is one card in review (`src/ui/ApplicationCard.tsx`), with Claude's whole answer, the
  conversation, and what it changed in the CV, the letter and the email, before and after, each with its own
  Revert (`src/ui/JobSteps.tsx`). The answers are one line there, with a button to their own tab. It's there while something of Claude's waits for a yes, or it asked something. Its
  window on the Jobs page reads the same data (`src/jobs/application.ts`), and has the changes in its history.
- **"Ask Claude to adjust"** on an answer (`src/ui/JobAsk.tsx`) makes a request that can only save that one, which
  the database holds it to (`job_ask_answer` in egito-backend).
- **Edits by hand** to an answer, a CV or a letter show beside Claude's, with who made them, when, and the text
  before and after. When an Admin made them, "Does it still sound like Roger?" asks their Claude, which only
  answers and changes nothing (`VoiceCheck` in `src/ui/JobAsk.tsx`).
- **A job's drafts** are on its card (`src/ui/JobDrafts.tsx`) and in its window, which has a button for each
  document on top (`src/ui/JobPapers.tsx`), then the link to the form (`src/ui/JobApply.tsx`), the post and the
  answers. The questions Claude couldn't answer come first. `applyAt` in `src/jobs/search.ts` knows where each job board has its
  form. For any other site, the link opens the post.
- **Attaching a document** (`src/ui/AttachDocument.tsx`, `src/jobs/attach.ts`) puts a document of
  the library with a job, or one that's written or pasted there. It's in the job's window, the document's editor and
  its menu in the library. Anything can still go with a job that was sent, with the day it was sent on, which is where
  it shows in the history. One that's on the
  site or belongs to another job goes as a copy, and so does one that was sent, when the job wasn't. Attaching the document itself takes its card off the
  Changes page, and the form says so. "Take off" leaves it in the library.
- **Filling in a form** is done by hand. The job's window has a button that copies each answer
  (`src/ui/CopyButton.tsx`), a menu for the PDFs and the letter's words (`src/cv/ready.ts`), and what every form asks
  for, like an email and a phone number (`src/ui/FormDetails.tsx`). Those are kept in the database, never here.

Commits name the person Claude worked for. Claude is never an author of one, or named in it.

What Claude may do is held by the database and the `career` function in egito-backend.

## Emails, direct messages and form answers

They are documents too, with their own tabs in Documents and buttons to and from their job.

- **An email** (`src/ui/EmailEditor.tsx`) is text with a few lines on top: To, Cc, Subject and Attachments
  (`src/cv/email.ts`). It's typed as it will look. "Copy for Outlook" copies it with its look
  (`src/cv/emailLook.ts`), and "New email in Outlook" has the Owner's Claude put it in Outlook as a
  draft (`src/ui/OutlookDraft.tsx`). Claude's Outlook connector can't attach files, so the PDFs are downloaded there
  and added by hand. An attachment is another document of the library. Nothing is sent from the panel.
- **A direct message** is for LinkedIn or Reddit, in the same editor, as plain text. What was said before it is one
  text beside it (`src/ui/Conversation.tsx`), which Claude reads to write the answer. A job can have several.
- **Form answers** (`src/ui/AnswersPage.tsx`) are by job, with one question per row. Each opens in an editor
  with the same live typing, comments and history as the rest (`src/ui/AnswerEditor.tsx`).

## The CV library

Every CV is a [Typst](https://typst.app) text in the database, with a shared layout it
imports as `layout.typ`. The CVs page lists, copies, tags, archives, uploads and downloads
them. CVs go in folders, which can hold other folders, and deleting a folder moves what's in
it to the folder it was in. CVs and folders move by dragging, and a right-click on one opens
its menu (`src/ui/Menu.tsx`). A CV's category is the kind of job it's for, with an icon that
stands for it in the list (`src/ui/CvList.tsx`, `src/ui/CvCategories.tsx`), and the role page
of the site that its CVs link to. The layout gets that role as `sys.inputs.role` and writes the
links with it. To build a downloaded CV with the same links, pass the role in its first line,
like `typst compile --input role=developer cv.typ`. Layouts have
their own list. A CV opens in an editor with the finished page beside its text, and everyone
who has it open types in the same text at once. The button beside the back arrow opens the CVs
in their folders, to go to another one, compare it with the open one, or add one
(`src/ui/CvSidebar.tsx`). A right-click there opens the same menu as in the library
(`src/ui/useCvMenu.tsx`).
The lines between the list, the text and the page can be dragged (`src/ui/Divider.tsx`), and the
page is drawn whole unless a zoom is picked.
The game editor has the same list (`src/ui/Sidebar.tsx`), line, search and text settings
(`src/ui/textLook.tsx`).

- **Drawing:** Typst itself runs in the browser, in a worker (`src/cv/typst.worker.ts`,
  through [typst.ts](https://github.com/Myriad-Dreamin/typst.ts)). It loads only when a CV
  is open. The first time downloads about 11 MB, and the browser keeps it after that. The
  three `@myriaddreamin` packages share one exact version, `0.8.0-rc4`, which runs Typst
  0.15.1. Use the same Typst to build a CV on a computer, or its lines can break elsewhere.
- **Editing together:** `src/cv/live.ts` sends each edit to the database (`cv_push`), which
  puts them in one order, and redoes the edits it hadn't seen yet on top of everyone else's
  (`cv_pull`). Nothing is ever written over. Edits, comments and cursors are announced on a
  private Realtime channel per CV (`src/channel.ts`). Without it, saving still works and the
  editor asks for news every few seconds.
- **What a name does:** the pointer over a name of the layout shows the code that defines it, with a
  button that opens the layout there (`definitionOf` in `src/cv/functions.ts`). Typst's own
  functions show what they're for.
- **Where a look comes from:** the pointer resting on a heading, a bullet or plain words shows the
  `set` and `show` rules that reach it, the closest first (`src/cv/styles.ts`). It reads the code
  without running it, so a rule behind an `if` counts too, and a style passed around in a variable
  isn't found.
- **Colors:** `src/cv/highlight.ts`, which tells the code from the text it's in.
- **Comments:** while the Comments tab is open, a new comment is about whatever is selected in the
  text. Its border has its author's color, which each person picks in the account menu, and its
  background the color they gave it, which its words in the text have too
  (`src/content/colors.ts`). The circles beside a line are the people who commented there.
  Enter adds a comment, and Shift+Enter starts a new line.
  The lists of CVs show how many open ones each has (`src/ui/CommentCount.tsx`).
- **The layout:** picked above the page, or in the CV's details. One that was sent keeps its own.
- **Files and packages:** a CV can use its own pictures, fonts, data and `.typ` files, kept in
  private storage, and community packages, which come straight from `packages.typst.org`. A new
  CV can start from one of the community's CV templates.
- **History:** in the panel's own history drawer and comparison screen (`src/ui/CvHistory.tsx`, on
  the pieces in `src/ui/History.tsx`). Every version keeps who typed in it, and is drawn with the
  layout and the files it had then. A new one starts after 30 minutes, or when someone names it.
- **Comparing two CVs:** `src/ui/CvCompare.tsx` draws both and marks the wording only one of them
  has. A phrase of three words or more that's in both isn't marked, wherever it is
  (`phraseChanges` in `src/content/compare.ts`). Layouts are compared by their text.
- **Checks:** `src/cv/checks.ts` holds plain functions with nothing of the panel in them. The words
  they look for are in the database, since this code is public, and are edited with "Words to
  avoid" on the CVs page or in a CV's Checks tab.
- **Review:** a CV, letter or layout that isn't what was published last has a card on the Changes
  page, which the database puts there and takes off (`cv_review` and `one_workflow` in
  egito-backend). The card compares its pages and its code (`src/ui/CvEditCard.tsx`), and "Compare with" picks
  what with: the one it was copied from, the published version, or the text without what one request to Claude
  changed (`readEdits` in `src/cv/edits.ts`). One written from scratch has only its own page. Its history is on
  the card and over the comparison (`src/ui/DocumentSteps.tsx`), the same as an application's. An Admin can
  take it through every step, since it never goes to the site or its public repo. Discard brings
  the published version back (`src/cv/edits.ts`).
- **On the site:** "Put on the site" makes the PDF and asks for it to replace one of the site's
  CVs. That's a change like any other upload, already in review, and later edits don't touch it.
  Its card draws both CVs from the versions they were made from (`src/ui/CvCard.tsx`). What the
  site has is recorded when the PDF is published.
- **Sent to an employer:** "Lock as sent" freezes the CV with its layout, files and packages,
  and keeps the PDF.
- **Fonts:** Latin Modern, in `src/cv/fonts` with its license. A template that needs another font
  has to get it uploaded in the CV's Files.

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
- A phone's back button closes one thing at a time: the keyboard, then what's open over the
  page, then the page (`src/ui/useCloseRequest.ts`, `src/ui/useKeyboard.ts`). The panel's own
  back arrows go back too, so they don't add a page to go through again (`src/ui/back.ts`).
- Everyone with a role can comment on the text, a picture or the whole post, like on a CV. The
  comments go by game, so they stay after a commit. A comment keeps its words and some of the
  text around them, which finds it again in both views and after edits
  (`src/content/anchors.ts`). Without the words, it says they aren't in the text anymore.
- People who have the same game open see each other's edits as they type, in both views, and
  each other's cursors (`src/ui/usePostLive.ts`). The text travels as the ordinary saved
  changes: the database announces each one on the private `posts` channel, and the panels read
  it and merge it. Cursors and who's here go through a channel per game (`src/channel.ts`).
  Without the channel, the editor asks for news every few seconds and shows no cursors.
- `src/content/body.ts` checks the tags against the rules the site's components set.
  Problems show under the box with their line, and Commit waits until the red ones are
  fixed. The tests run that check on every game page, so it never refuses a page the site
  builds.
- The preview beside the box is drawn by the site's own stylesheet at a desktop page width
  and scaled to fit, with a Phone switch for the stacked layout.
