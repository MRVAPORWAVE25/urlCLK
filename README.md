# urlCLK

Simple client-side "URL cloaker" that loads a target site inside a sandboxed iframe.

Deployment (GitHub Pages)
1. Push this repository to GitHub.
2. In the repository settings -> Pages, choose the main branch (or gh-pages) and root folder.
3. After enabling Pages, your site will be available at https://<your-username>.github.io/<repo-name>/.

Notes
- The app uses a sandboxed iframe to limit top-level navigation; full external navigation must be explicitly allowed by the user.
- Browsers require a user gesture for Fullscreen API; the "Enter fullscreen" button requests fullscreen for the iframe.