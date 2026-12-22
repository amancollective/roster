# Roster brand

![Roster brand board](brand-board.png)

**The idea:** A roster: the list of people you are working with, kept in order, so nobody who asked for your time is forgotten.

## Files

All in [`assets/brand`](../assets/brand).

| File | Use it for |
| --- | --- |
| `roster-logo.svg` | The main logo on light backgrounds. |
| `roster-logo-on-dark.svg` | The logo on dark backgrounds. |
| `roster-logo-transparent.png` | The main logo where SVG isn't accepted. |
| `roster-logo-on-bg.svg` / `.png` | The logo on its own background colour, for social posts and previews. |
| `roster-wordmark.svg`, `roster-wordmark-on-dark.svg` | The name alone, where the symbol already appears nearby. |
| `roster-symbol.svg`, `roster-symbol-on-dark.svg` | The symbol alone: avatars, favicons, small spaces. |
| `roster-app-icon.svg`, `roster-app-icon-1024.png` | App and home screen icons. |

## Colour

| Name | Hex | Use |
| --- | --- | --- |
| Mist | `#EFF3FF` | The main background. |
| Card | `#FFFFFF` | Panels and forms. |
| Ink | `#0F1A45` | Headings and text. |
| Body | `#46507A` | Longer text. |
| Blue | `#2B4BDB` | From the logo: buttons and links, with white text. |
| Coral | `#FF7A45` | From the logo: booked calls. For shapes, not text. |

Ink on Mist has a contrast of 15.1 to 1 and Body 7.0 to 1. White on Blue is 6.7 to 1. Coral on Mist is only 2.3 to 1, so it is used for dots and shapes, never for text.

## Type

- **Logo:** the wordmark is drawn as outlines in the SVG files. Use the files instead of retyping it.
- **Headings and text:** Host Grotesk.
- **Numbers and code:** JetBrains Mono.

All are free under the SIL Open Font Licence and ship in [`site/fonts`](../site/fonts).

## Logo rules

- Leave clear space around the logo at least half the symbol's height on every side.
- Smallest size: 96 pixels wide for the full logo, 20 pixels for the symbol.
- Use the main files on light backgrounds and the `-on-dark` files on dark ones. Don't put the logo on busy photos.
- Don't stretch, rotate, recolour, add shadows or outlines, or rearrange the symbol and the name.

## Voice

Warm and plain, like a good assistant: "Hannah booked a call for Thursday at 10. Her reminder text goes the day before."

## Using the name and logo

The code is released under the GNU Affero General Public Licence, version 3, but the Roster name and logo identify this project. You're welcome to use them to point to Roster, for example in an article, a tutorial or a link to this repository. Please don't use them as the name or logo of your own product, a fork you publish, or a hosted service, and don't suggest that Roster or Aman Dudeja endorses something it doesn't. If you publish your own version, give it its own name.
