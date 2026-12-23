# Mindfield

A responsive psychology learning journal built with HTML, CSS and JavaScript. Every visitor reads and writes the same Firestore journal under `users/global`. No account or sign-in is required.

## Access and privacy

**The global journal is public.** Anyone who can access the Firebase project can read, add, edit or delete its entries and custom categories once the included rules are published. Version history and trash are public too. Do not store sensitive or private observations here. The rules validate writes but cannot identify or authorize individual visitors.

## Run locally

From this directory, run

```powershell
python -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). Use a local server rather than opening index.html directly. Firebase and the optional web fonts require internet access.

## Firebase setup

The supplied web app configuration is already in **firebase-config.js** for project `mindfield-39c3c`. The browser initializes Firebase App and Firestore using the modular CDN SDK. Analytics and Firebase Authentication are not required.

1. In the [Firebase console](https://console.firebase.google.com/), open the project and create a Cloud Firestore database if one does not exist.
2. In Firestore → Rules, paste the contents of **firestore.rules** and publish. Alternatively, with the Firebase CLI installed and authenticated, run `firebase deploy --only firestore:rules --project mindfield-39c3c`.
3. Refresh the site. The first entry or custom category creates the corresponding collection automatically.

For another project, replace the exported object in **firebase-config.js** with its web app configuration. Never place service account credentials in this file. Host the static files over HTTPS for deployment.

## Using the journal

- Add a learning with a title, date, category and main concept. The concept editor supports bold, italic, underline, strikethrough, headings, quotes, bulleted and numbered lists, highlights, inline code, web links, undo and redo. It also shows a word count. Other reflection fields and tags are optional.
- Browse and filter entries in My Learnings. Open an entry to read it or save it as a PDF through the browser print dialog.
- Manage custom categories in Categories. Reassign entries before removing a category in use.
- Select a day in Learning Calendar to see its entries. Insights shows the last seven days, current streak, monthly count and category distribution.
- Bookmark entries using the bookmark button. Export the journal as JSON from Insights.
- Use Ctrl+K or Command+K for quick search. Use Ctrl+Shift+S to show or hide the sidebar. The desktop sidebar and theme preferences are saved in the browser.
- Drafts automatically save to this browser's local storage. Reopen Add Learning or the same entry's editor to resume. Discard draft explicitly to remove it. Saving to Firestore clears the corresponding local draft.
- Insights includes a yearly activity heatmap with year navigation and date selection.
- Word of the Day has a separate vocabulary history with a word, date, meaning and personal notes. Rich formatting is available for each detail.
- Quotes has a searchable-in-page collection of saved quotes with author, source, date and tags, plus edit and delete actions.
- Add source references in the editor with a type, title, optional creator and web link.
- Open Version history on a learning to preview and restore earlier edits. Restoring also archives the current version.
- Reading mode provides a distraction-free view with adjustable text size and font.
- Deleted learnings move to Trash bin. Restore them or confirm permanent deletion, which also removes their version history.

Dates use local calendar days in YYYY-MM-DD format. A streak counts consecutive days ending today or yesterday. The monthly count uses the current local month.

## Files

- `index.html`, `styles.css` — page shell and responsive design
- `app.js` — views, interactions and statistics
- `icons.js`, `art.js`, `favicon.svg` — SVG artwork
- `dropdowns.js` — styled, keyboard-accessible dropdowns
- `editor.js` — concept formatting and safe HTML handling
- `drafts.js`, `sources.js`, `heatmap.js` — local drafts, source references and activity visualization
- `firebase.js` stores the shared quotes and words alongside journal records
- `firebase.js`, `firebase-config.js` — Firestore integration and web configuration
- `firestore.rules`, `firebase.json` — rules and CLI configuration

## Data paths

- `users/global/learnings/{learningId}`
- `users/global/categories/{categoryId}`
- `users/global/versions/{versionId}`
- `users/global/words/{wordId}`
- `users/global/quotes/{quoteId}`

Live listeners keep open views updated across visitors. Firestore rules must be published in the configured project before reads and writes can succeed.
