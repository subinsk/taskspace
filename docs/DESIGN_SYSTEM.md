# Design system

The website is the only user interface. Its colours, type and motion are defined in
`taskspace-website/src/app/globals.css`.

## The idea: colour means project

Every space has its own colour. The switcher at the top of the sidebar, the page behind its tabs, its buttons, links and
selections all use it, so a glance tells you which project you are in. When you switch space, the colour glides
to the new one.

- `src/lib/spaceColor.ts` holds the colours and gives one to each space. It follows from the space's id, so it is
  the same on all your computers. If two spaces would get the same one, the second takes the next free colour.
- A colour is set with the CSS variable `--space` on any element, and everything inside follows it. Use the classes
  `bg-space`, `text-space`, `border-space`, `bg-tint` (what the mouse is on, or what is selected) and `bg-sheet`
  (the page, with a little of the colour).
- White text must be readable on every one of these colours: contrast 4.5 or more.
- On the website's own pages `--space` is the brand red, and on the overview of the app it is a dark blue-green.

## The sidebar

The sidebar shows one space at a time. The switcher at the top names it and lists the others, with Unsaved and
"New space" at the end. The three dots next to it rename, share and delete the space. Below are its groups; "All groups"
is the space's own page.

## Colours

| Class | Light | Dark | Use |
|---|---|---|---|
| `brand` | `#FF4940` | same | The red square in the logo. Too light for white text |
| `space` (default) | `#D92F26` | same | Buttons and links outside a space: the brand red, dark enough for white text |
| `foreground` | `#12303A` | `#E6F0F2` | Text |
| `muted` | `#4E6974` | `#AFC2C8` | Less important text |
| `ink` | `#12303A` | `#08161B` | The sidebar and dark sections, with white text in both themes |
| `background` | white | `#10232B` | The website's own pages |
| `surface` | white | white, 6% | Cards |
| `raised` | white | `#1C333C` with 14% of the space | Menus, dialogs and outlined buttons |
| `well` | white | black, 28% | Text boxes and tick boxes |
| `mist` | `#F1F5F6` | white, 7% | Areas inside cards and dialogs |
| `field` | `#7D97A0` | `#76929C` | Borders of text boxes and tick boxes |
| `line` | `#D8E3E6` | white, 14% | Thin dividing lines |
| `danger` | `#B91C1C` | `#FF9C94` | Deleting things and errors |
| `notice` | `#FFE9B8` | `#4A3C16` | Something that needs an answer |

Green (`emerald-600`, `emerald-400` on dark) marks a tab that is open in the browser. On dark areas add the class
`on-ink`, so that the keyboard focus is visible.

## Dark theme

People choose light, dark or the same as their computer (the default) in the sidebar or the footer. The choice is kept in
that browser. `src/lib/theme.ts` sets `data-theme` on the page before it is drawn, so it never flashes white.

- Use the classes above and a new part works in both themes. Never write `bg-white` for a card; `dark:` is for exceptions.
- The closer to the person, the lighter: sidebar, page, card, menu.
- As a background, a space's colour is the same in both themes, with white text. As text or a line (`text-space`,
  `border-space`) it is mixed with white on dark, because the pure colours are too dark to read there.

## Type

One typeface, Archivo. Headlines use its wide, heavy cut (`type-wide`), which matches the blocks of the logo.
Everything else uses the normal width.

## Shapes

The active space or group in the sidebar is one piece with the page, like the active tab of a browser
(`joined-tab`). Spaces are drawn as folders on the overview and the sign-in pages.

## Motion

Things move to show what changed: tabs slide in when a group opens or a new one is saved, menus grow from their
button, the active tab joins the page. Nothing moves on its own, except once on the home page, where the
example browser switches through its projects and then stops. Everything is off for people who chose less motion
in their system settings.

## Parts to reuse

`src/components/ui/`: `Button`, `Dialog` (with `ConfirmDialog` and `NameDialog`), `Menu`, `fieldClass` and `TickBox`
(in `Field.tsx`), `Spinner`. The logo is `src/components/Logo.tsx`; it takes the text colour, so it works on light
and dark.

## Logo files

In `assets/brand`: `logo-light.svg` and `icon-light.svg` are for light backgrounds, `logo-dark` and `icon-dark` for dark
ones. The website's `public/icon.svg` holds both icons, and follows the theme of the browser.
