// Include readable HTML for direct visits from organizers and campaign reviewers.
const fs = require('fs');
const path = require('path');
const policies = require('../src/components/Pages/partyPolicyContent');
const build = path.resolve(process.env.BUILD_PATH || 'build');
const { files } = JSON.parse(fs.readFileSync(path.join(build, 'asset-manifest.json'), 'utf8'));

for (const [slug, policy] of Object.entries(policies)) {
  const title = policy.title.replace(/&/g, '&amp;');
  const page = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${policy.description}">
  <title>${title} | US Airsoft World</title>
  <link rel="icon" href="/favicon.ico">
  <link rel="stylesheet" href="${files['main.css']}">
</head>
<body>
  <main class="party-policy">
    <p><a href="/">US Airsoft World</a></p>
    <article><h1>${title}</h1>${policy.body}</article>
  </main>
</body>
</html>\n`;
  const directory = path.join(build, slug);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'index.html'), page);
}
