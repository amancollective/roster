# Contributing to Roster

Thanks for helping. Roster is for coaches, small agencies and consultants who need a CRM that is already set up for how they sell. It sends messages in their name, so changes that keep it polite, honest and within the law are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install from npm: Roster uses only what comes with Node.

```bash
npm run dev     # the dashboard at http://localhost:8080
npm test        # bookings, follow-ups, consent and the public pages
npm run build   # after changing src/, copy it into the demo
```

How it fits together:

| Path | What it does |
| --- | --- |
| `server.mjs` | The HTTP routes: the dashboard, your public pages, the unsubscribe link and the calendar feed. |
| `src/templates.js` | The ready-made setups: stages, the booking page and the follow-ups for each kind of business. |
| `src/core.js` | Contacts, the pipeline, bookings, follow-ups, reports and the dashboard's routes. |
| `src/pages.js` | The public landing, thank-you and unsubscribe pages. Plain HTML that works without JavaScript. |
| `src/slots.js` | Free times to book, from your hours and your calendar's busy times. |
| `src/send.js, src/smtp.js` | Sending email through your own mail server, and texts through Twilio. |
| `src/sim.js` | A made-up coaching business, for the demo and the tests. |
| `site/app/` | The dashboard. Also the demo. |
| `test/` | Tests using Node's built-in test runner. |

## Guidelines

- **Consent first.** Emails go only to people who asked to hear from you, texts only to people who ticked the box, and every email can be stopped with one click.
- **Ready on day one.** A new user picks their kind of business and gets a pipeline, a page and follow-ups that already make sense.
- **Works without JavaScript.** The public pages are plain HTML forms.
- **No dependencies.** Roster uses only Node.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [GNU Affero General Public Licence, version 3](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
