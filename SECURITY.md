# Security policy

PageFossil runs as a script inside the page you choose, in your own browser. It makes no requests to any PageFossil server; the only requests are fetches of the page's own fonts and images for embedding.

## Reporting a vulnerability

Please use GitHub's **private vulnerability reporting** ("Security" tab, "Report a vulnerability") rather than a public issue. Include steps to reproduce and the affected version. You will get a reply as soon as the maintainers can; please allow a reasonable time before disclosing publicly.

## Things worth reporting

- A way for a hostile page to read data from, or run code through, the PageFossil panel or the saved file beyond what that page could already do.
- Saved files that include data they should not (for example, password values).
- The extension requesting or using more access than the `activeTab` and `scripting` permissions allow.

- A way for a page to make PageFossil send a write request, accept a dialog, or click something it was told to skip (see "Safety" in the README for what is known not to be covered).

## Good to know

- Saved HTML files contain a small replay script and the page's own content, including anything you typed. Treat them as you would any file containing personal data, and use **Redact my answers** before sharing.
