# Verso.
One day. One poem. A moment to read.
 
## Preview locally
`python3 -m http.server`, then open http://localhost:8000. Opening index.html directly will not work.
 
## Deploy on GitHub Pages
1. Create a GitHub repository.
2. Upload these files to its root.
3. Open Settings, then Pages.
4. Choose "Deploy from a branch", your branch, and `/ (root)`.
5. Save and wait for deployment.
 
## Add a poem
Add an object to `poems.json` with a new, permanent `id`. Required: `id`, `title`, `author`, `language`, `text`. Use `\n` for line breaks and `\n\n` between stanzas.
`copyright_status`: public_domain, licensed, permission_granted, original or unknown. Check translations and editions separately.
Never delete or rename a published poem. `"active": false` removes it from future cycles, the archive and random discovery; dates already scheduled keep it.
 
## Update the schedule (at least monthly)
1. Commit your `poems.json` changes.
2. Open `<your-site>/#/maintain`, copy the text, replace `manifest.json`, commit.
 
Existing cycles are never changed. New poems join the next new cycle.
Past the last published cycle, the site shows a *provisional* pick that can change if the collection changes, so publish ahead of time.
The year's last cycle is cut short on 31 December. `pending` lists active poems not yet scheduled.
 
The day changes at midnight in each visitor's own time zone. Future dates are hidden in the interface, but the files are public.
 
