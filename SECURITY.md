# Security policy

## Supported versions

Only the latest release receives security fixes. Releases are listed on [GitHub Releases](https://github.com/jessevl/lighthouse/releases); the image is `ghcr.io/jessevl/lighthouse`.

## Reporting a vulnerability

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Please do not open a public issue or pull request for a security problem.

Include the version, what you did, what happened and what you expected. A proof of concept helps.

## What to expect

You get an acknowledgement, then a fix in a new release, and a security advisory on GitHub that credits you if you wish. If a report turns out not to be a vulnerability, you get the reasoning.

## Security model

- **Nobody can sign up.** The first account is the owner, who adds the others. On a standalone server the owner is also the PocketBase superuser with the same e-mail and password, and can read and change every user's data. Under Yard the superuser is a separate database admin.
- **Lighthouse is meant to sit behind a reverse proxy with HTTPS.** Rate limits are keyed by client address, so the proxy must pass it on and `LIGHTHOUSE_TRUSTED_PROXY_HEADERS` must name the header (see [deploy/README.md](deploy/README.md)).
- **The superuser works only from the home network,** and PocketBase's dashboard is off unless `LIGHTHOUSE_ALLOW_ADMIN_UI=true`.
- **HTML from outside is cleaned twice,** on the server before it is stored and in the browser before it is shown, and a Content-Security-Policy keeps scripts to this origin and YouTube's player. A book's own scripts never run.
- **Every address a user supplies is fetched through one guarded client.** It refuses private, loopback and link-local addresses (unless `ALLOW_PRIVATE_NETWORK_FEEDS=true`), checks every redirect and caps the size of every answer.
- **Stored secrets are sealed** with AES-256-GCM under a key derived from `SECRET_KEY`, and the API masks them.
- **AI and speech run on your own server,** through Compass, and only when you set it up.

The details are in [docs/operations/SECURITY.md](docs/operations/SECURITY.md).
