# Wonderland Studio

A local content editor for the **Wynter's Wonderland** Jekyll site. It edits the site's Markdown files in place and binds to `127.0.0.1` only.

## Set up on a new computer

**Windows:** the Studio runs inside WSL (Ubuntu). Once, in **Windows PowerShell**:

```powershell
wsl --install -d Ubuntu     # then restart if it asks, and finish Ubuntu's first-run username/password
```

Then open **Ubuntu** and run:

```bash
git clone -b tags-and-setup https://github.com/Nermeta/Wonderland-Studio ~/Wonderland-Studio
cd ~/Wonderland-Studio
bash install.sh             # add --with-preview to also install Ruby for the Preview button
```

`install.sh` is safe to run again. It installs git/curl if missing, installs Node through nvm if Node is missing or older than 18, runs `npm install`, clones the website into `./site`, checks everything with `npm run doctor`, and makes the desktop icon. Then double-click the icon. Keep the Studio in your Linux home folder (not under `/mnt/c`).

**Linux / macOS:** the same `git clone` and `bash install.sh`.

**Check a computer at any time:** `npm run doctor` lists what is ready and, for anything missing, the exact command to fix it (Node 18+, git and your git name/email, packages, the website folder, GitHub reachable, GitHub sign-in for pushing, Ruby for Preview, the desktop icon). `npm run doctor -- --fix` also installs packages and fetches the site. Pushing needs a GitHub sign-in the first time: `sudo apt install gh`, then `gh auth login` and `gh auth setup-git`.

By hand instead: `npm install`, `npm run setup` (clones the website into `./site`, ignored by this repo's git), `npm start` (http://localhost:4747). To use an existing clone of the site, copy `config.example.json` to `config.json` and set `"repo"`, or run with `JEKYLL_REPO=/path/to/site`.

Push your site branches before switching computers. Anything not pushed lives only in that computer's `./site`.

## A desktop icon

`npm run launch` starts the Studio if it isn't running and opens it in your browser (the first run on a new computer also installs the packages and fetches the site). `npm run shortcut` puts a **Wonderland Studio** icon on your desktop that does exactly that:

- **Windows with WSL (Ubuntu):** run `npm run shortcut` once in your Ubuntu terminal, in this folder. It creates a desktop shortcut that starts the Studio inside WSL and opens it in your Windows browser. A window stays open while the Studio runs; close it, or use **Settings → Quit the Studio**, to stop. Right-click the icon to pin it to the taskbar or Start. If the shortcut opens and closes straight away with “npm: command not found”, your Node install loads only in interactive shells; add its setup lines (for example nvm's) to `~/.profile`. `npm run shortcut -- --print` shows what it would create without changing anything.
- **Linux:** the same command creates a `.desktop` launcher. **macOS:** it creates a `Wonderland Studio.command` file on the Desktop.

## What it edits

The **Content** menu in the header (it shows the collection you're in) lists every collection, named like the site nav:

| Tab | Directory | Notes |
| --- | --- | --- |
| Library | `_book-reviews/` | Cover preview (local `assets/images/covers/<isbn>.jpg`, else Open Library by ISBN) and a **Look up ISBN** button that searches Open Library by title and author |
| Emblems | `_certifications/` | **Certification** (badge art, shape picker with live display-case preview) and **Education** kinds |
| Discoveries | `_deep-dives/` | |
| Garden | `_learning-logs/` | **Subject** and **Leaf** kinds (a leaf is something you learned or thought about, and belongs to a subject) |
| Explorations | `_tutorials/` | New files get the `YYYY-MM-DD-` prefix the existing ones use. Recipes don't, and open on their combinations, to rate them or add one; the form for boxes and steps is under Recipe settings |
| Journeys | `_journeys/` | Trips you took to learn something. Hidden on the website until you publish one |
| Field Notes | `_writeups/` | One specific thing you took on, in any subject, and how it went. Grouped into notebooks; a blank **Notebook** uses its subject's domain |

**Daily log**, **Journal**, **Tags**, **Guide** and **Settings** are separate tabs. The Guide says what to put where, and every new entry has a short **What goes here?**

Every section has an optional **Subject** field. It lists the entry on that subject's page in the Garden, and links back. (In the files it is still `skill`.)

## Daily log

One form a day covers every subject that is in progress: check off what you did, and add minutes or a note if you like. The checkboxes come from the subject's **Daily rhythm** field. Each day is one file in the website's `_data/daily/` folder, with its own draft and ready state, and saving an empty day removes it. The website lists practiced days under **Recent practice** on each subject's page. **Keep this note off the page** hides a note there, but once published it is still in the website's public repository.

Forms come from per-collection schemas (`lib/schemas.js`) and show the `layout` and `public` default read from `_config.yml`. The Preview tab renders the entry's front matter and Markdown in the site's look (an approximation; a real Jekyll build is the final word). The **Visible to the AI chat** switch writes `public: false`, which keeps the entry out of `context.json`.

## Tags

- **Tags tab:** every value of `tags`, `tech_stack`, `tools`, `genre` and `skills`, with counts, a usage bar, and the entries that use each one (click an entry to open it). Filter by used once / used 2+ times / spelling clashes. A clash means one field spells the same tag two ways (`DNS` and `dns`). A note such as *also "DNS" in skills* means a different field spells it differently; fields are separate vocabularies, so that is informational only.
- **Normalize on save:** a tag you add takes the spelling already used most often (type `DNS`, get `dns`). Tags already on an entry are never rewritten.
- **✦ Suggest tags** (tags field): scores your existing tags against the entry's title, summary, topic and body, and also offers the entry's own tech stack/tools/genre values. Offline and private. Click a suggestion to add it; dashed ones are new to your vocabulary.
- **Ask Claude** (optional): appears when an API key is set. It sends the entry's title, summary and body, plus your tag vocabulary, to the Claude API and returns up to 8 tags, reusing your spellings. Set `ANTHROPIC_API_KEY` in your environment (preferred), or `"anthropicApiKey"` in the git-ignored `config.json`. The model defaults to `claude-haiku-5-5`; override with `STUDIO_TAG_MODEL` or `"tagModel"`. It costs API usage per click.

## Journal and journeys

**Journal** is for quick private notes while you're away. Name a trip, pick what kind of note it is, type and press **Add to journal**. With no signal, notes wait in that browser and are sent when it's back (the page has to be open already). To open straight to it from a phone, add `<your Studio's address>/?journal` to the Home Screen.

The website's repository is public, so the journal is kept beside the Studio's settings (`journal.json`, git-ignored; online, your private bucket) and never in the site folder. **Make a journey** copies the notes you leave checked into a new entry in **Journeys**, under matching headings and without their dates. Until you press **I'm home**, publishing reminds you that pages can show today's date.

**Map**, in the same tab, is for private pins: memories, favorite places, where you learned something, where you want to go. Press **Pin where I am**, tap the map, or type an address, a place name or coordinates. Each pin can have a date, which you can change or leave empty. Pins are kept in the same private file and are never copied into a journey. The map pictures and search come from OpenStreetMap, which can see which area you look at, what you search for and your Studio's address, but not your pins. Coordinates you type are read in the browser and never looked up.

A journey shows only a region, season and year. The website's Journeys section stays hidden until one is published. Leaves, field notes and the rest get an optional **Journey** field once there is a journey to choose.

## Templates and starting from an existing entry

- **Start from** (top of every new-entry form) copies another entry's fields and body but not its identity (title, date, ISBN, summary), so a new tutorial can reuse an older one's tags and structure.
- **Markdown templates:** the **Templates** menu above the body has built-in skeletons that mirror the headings of your own entries (field note, box writeup, tutorial, deep dive, new subject, leaf, book review, certification notes, checklist, pros and cons, command and output). Pick one to fill an empty body or insert at the cursor. **Save this body as a template** keeps your own, for one collection or all of them, in `templates.json` in the Studio folder (commit it to take it to another computer).

## Auto-fill and writing

**✦ Auto-fill empty fields** (top of every form) proposes values for blank fields only, and you review each one before it is applied (**Use** or **Use all**). It works offline:
- **Minutes to read:** about 200 words a minute, with code counted slower.
- **Summary:** the opening paragraph, to edit.
- **Topic, category, domain:** the most common value among entries that share your tags, otherwise a value already used that is named in the title or tags.
- **Platform and difficulty (Field Notes):** from the title (`HTB:`, `THM:`) and the box info table.
- **Covers, tools, tags:** your existing values that the entry names, plus any of its tags that are in that vocabulary.
- **Audience:** the most common one in the collection. **Subtitle (Garden):** the title without “Study Log”.

**Auto-fill with Claude** (needs an API key) also fills what rules can't, such as Difficulty and Outcome. Difficulty and Outcome must be one of the field's allowed options. It sends the entry's title, tags and body to the Claude API.

The body box has a Markdown toolbar (bold, italic, headings, lists, quote, code, link, table, divider; Ctrl/Cmd+B, I and K work too, and undo works). The **⛓** button links to another page on the site: search your pages and entries, pick one, and it inserts `[text](/section/page/)` (it wraps the text you selected, or uses the page's title). Entries without a page of their own (Emblems) are not listed. **Writing focus** (or Ctrl/Cmd+Shift+F) hides all the fields so only the body shows; it is remembered in your browser.

## Covers and ISBN lookup

The site's deploy workflow downloads covers from Open Library and caches them, so a fresh clone often has no `assets/images/covers/` files. The Studio therefore shows the local file when there is one and otherwise finds one on Open Library the way the website's build does: by ISBN, then any edition of the same book, then title and author (these are sent to openlibrary.org). **Look up ISBN** (Library form) searches Open Library with the title and author you typed. Pick a result to set the ISBN and fill in any empty author, page count, genre and topic. Genre and topic only use values you already have (plus fiction/nonfiction, inferred from Open Library's subjects), so a genre you have never used is not added automatically. **Page counts** come from the exact edition when Open Library knows it, else what is typical of the book's other editions: when you pick a result, type an ISBN, press **Find page count** or use **Auto-fill**. These need internet access.

## Credential links (Emblems)

Under **Credential link** there are two buttons. **Search the web** opens a DuckDuckGo search for the title, issuer and "certification" in a new tab; it needs no key and sends nothing from the Studio. **Find with Claude** (needs an API key) has Claude search the web for the issuer's official page and suggest the link, issuer, topic and skills. Review the card, then **Use these** fills the link and any empty issuer, topic and skills, reusing your existing spellings. Only `https` links are accepted. It uses Claude's web search tool, so it costs more than a tag suggestion; the model comes from `STUDIO_SEARCH_MODEL`/`"searchModel"` (default: the tag model). **Suggest skills** on the Skills field matches your existing skills against the title and description, offline.

## It only changes what you change

Saving never rewrites a whole header. Front matter is split into per-key blocks and **only keys whose value changed** are rewritten; everything else is kept byte-for-byte (comments, quoting, key order, date style, line endings, keys the editor doesn't manage). A no-op save writes nothing.

- Legacy values outside a field's usual options never block saving until you change that field.
- Duplicate keys are flagged; editing one keeps the last, as Jekyll does.
- If a file changes on disk while it is open, saving asks before overwriting.
- Delete moves the file to `.studio-trash/` in the site repo.

`npm test` runs the unit tests (tags, credentials, auto-fill, settings, site values, templates, the shortcut script), then copies your site to a temp folder, does a no-op save on every file, and fails if one byte differs.

## Publishing: draft → ready → website

- **Save draft** keeps a page in the Studio only. **Save as ready** saves it and marks it finished. Editing a ready page makes it a draft again until you mark it ready.
- **Publish** (header) lists what is ready and what is a draft. **Publish to website** asks you to confirm, then puts only the ready pages on your live site. Drafts are never sent, and a new badge picture goes along with its emblem.
- Behind that button the Studio makes a branch and a pull request and merges it, so each publish is recorded on GitHub and can be undone there with **Revert**. If GitHub will not merge it, the pages are listed as **Not live yet**: **Try again**, **Review** on GitHub, or **Take back** to return them to ready.
- If a page was also changed on GitHub, the Studio stops and says so instead of overwriting either version.

It works from `main` with no branches to manage. It needs the GitHub token (online) or the GitHub CLI's sign-in. The git panel below is still there for doing things by hand.

## Git: commit, push, review

The chip in the header shows the current branch, the number of changed files and any commits not pushed (↑2). Open it to create or switch branches, pick files, and commit with a one-line message (max 100 characters). Under **Share on GitHub**:

- **Check GitHub** runs `git fetch --prune`, so the status below it is current. **Pull updates** appears when your branch is behind and fast-forwards only.
- **Update from main** is for after you merge a pull request on GitHub: it switches to `main` and downloads the merged work (the Studio edits a local copy, so merged changes only appear after this). It refuses while you have uncommitted changes.
- **Push branch** pushes the current feature branch to `origin`. It refuses on `main`/`master`, refuses while files are uncommitted, never forces, and tells you to run `gh auth login` if GitHub rejects your sign-in.
- **Open pull request** appears once the branch is pushed: check the title, add a description if you like, and the Studio opens it on GitHub. If one exists, you get a link to it instead. It uses the GitHub token (online) or the GitHub CLI's sign-in (`gh auth login`); with neither, the button links to GitHub's own form. Merge it on GitHub.
- Commits on `main`/`master` are refused. Create a feature branch first, and check that your branch includes the newest `main` (the dialog says when it doesn't).

## Preview the site locally

**Preview site** (header) runs `bundle exec jekyll serve` in your site folder and shows its log, then links to `http://127.0.0.1:4000/`. It needs Ruby and Bundler on your computer (`sudo apt install ruby-full build-essential`, then `bundle install` once in `site/`). If something is missing it says what. Stopping the Studio stops the preview.

## Docker (optional, not yet tested)

The native setup above needs only Node and git. These files are provided for running the Studio in a container if you prefer:

```bash
mkdir -p site
cp .env.example .env     # set GIT_NAME, GIT_EMAIL (and optionally ANTHROPIC_API_KEY)
docker compose run --rm studio node scripts/setup.js   # clones the site into ./site
docker compose up --build                              # http://localhost:4747
```

The container runs as your own user (`STUDIO_UID`/`STUDIO_GID`, default 1000) so files in `./site` stay yours, and the port is published to localhost only. Commits need `GIT_NAME` and `GIT_EMAIL` because the container has no git identity of its own.

## Use it online (Google Cloud)

`cloud/deploy.sh` puts a private copy of the Studio on Google Cloud Run, so you can use it from any browser. Only the Google accounts you allow can open it.

**Before you start** you need:
1. A Google Cloud project with billing turned on (Google asks for a card even for free use).
2. A GitHub **fine-grained** token (GitHub → Settings → Developer settings) for **only** the website repository, with **Contents: Read and write** and **Pull requests: Read and write**, and nothing else.

Then open [Cloud Shell](https://shell.cloud.google.com), a terminal in your browser, and run:

```bash
git clone https://github.com/Nermeta/Wonderland-Studio && cd Wonderland-Studio
bash cloud/deploy.sh YOUR_PROJECT_ID
```

It shows a link that opens GitHub's token page already filled in, asks for the token (hidden as you paste) and prints the address when done. `bash cloud/deploy.sh --new-token` replaces the GitHub token.

**To update:** press **Settings → Update Studio**. It needs `bash ~/Wonderland-Studio/cloud/update.sh` run once first, and again whenever the Studio says an update changes the Google setup. Both put the newest `studio-online` online and keep your settings.

The button starts a Cloud Run job (`studio-update`) with its own account. The Studio may start that job and see how it went, and nothing more. The job always installs `studio-online` from GitHub, so whoever can change that branch can change your Studio: protect your GitHub account with 2FA.

**When the token expires:** the Studio warns you two weeks ahead. Go to **Settings → GitHub**, press **Make a token on GitHub**, choose the website repository, and paste the result. It is tested before it replaces the old one.

**If your project is not in a Google organization** (a plain Gmail account, for example), Google needs a few steps in its website once. The script prints them; until they are done the Studio stays closed to everyone, you included.

How it works:
- **Sign-in:** Google's Identity-Aware Proxy checks your account before a request reaches the Studio, and the Studio checks Google's signature again itself.
- **Your work:** each save, commit or branch change is stored in a private bucket before the Studio says it worked, with the last 20 copies kept. Nothing is public until you publish or push a branch.
- **Separate from your computer:** the online and local Studios each have their own copy of the site. Push from one before you carry on in the other.
- **Preview** builds the real website from what is saved, drafts included, and shows it inside the Studio. Only you can open it. If you change the website's Gemfile, run `cloud/deploy.sh` again.
- **Differences:** no **Quit**. It sleeps when unused, so the first page can take a few seconds.
- **Cost:** light use by one person should fit Google's free allowances, but Google does not stop at the free limit. Set a budget alert (Billing → Budgets & alerts) to be told if anything is charged.
- **Remove it:** delete the project, or the `wonderland-studio` service, the `studio-update` job, the `studio-updater` account, the `PROJECT_ID-wonderland-studio` bucket and the `studio-github-token` secret. Revoke the GitHub token too.

## Safety

On your own computer it binds to `127.0.0.1`, checks the `Host` header (DNS-rebinding guard), rejects cross-origin API calls, validates every filename, and only writes inside the collection folders, `assets/images/badges/` and `.studio-trash/`. Add `.studio-trash/` to the site's `.gitignore`; the git panel already hides it.

## Settings

The **Settings** tab edits `config.json` (git-ignored, saved with private permissions) and applies changes at once, no restart:
- **Claude API key** (write-only: the Studio shows only the last four characters and never sends the key to the browser), with a **Test** button that checks it against the API's free model list. An `ANTHROPIC_API_KEY` environment variable overrides it and is safer on shared computers.
- **Model** and **web-search model**.
- **Kitchen conversions**: your own ingredient weights and measures, over the standard ones. The recipe form looks up a weight for any ingredient without one in the USDA's foods (`lib/weights.json`, no internet needed) and keeps the one you pick here. **Search the web** there uses your API key.
- **Covers from Open Library** on or off (off keeps the Studio fully offline apart from Claude).
- **Branch prefix** for new branches, and the **preview port**.
- **Website** (edits the site's own files, so they show up as changed files in the git panel): site title, description, site address, contact email, GitHub username and the **chat worker address** (the Cloudflare Worker URL in `assets/js/chat.js`), with a **Test** button that checks the address answers. Only the changed lines are rewritten.
- **About this install**: version, address, site folder, and where the settings live. The site folder and Studio port are set in `config.json` (or `JEKYLL_REPO`/`PORT`) and need a restart.

## Not built yet

`_posts/` (only the default "Welcome to Jekyll" post), editing `_pages/` and the navigation (dropped for now), `context.json` regeneration, local Jekyll builds, tag rename/merge.
