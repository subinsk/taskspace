# Design system

The website is the only user interface. Its colours, type and motion are defined in
`taskspace-website/src/app/globals.css`.

## The idea: colour means project

Every space has its own colour. Its square in the sidebar, the page behind its tabs, its buttons, links and
selections all use it, so a glance tells you which project you are in. When you switch space, the colour glides
to the new one.

- `src/lib/spaceColor.ts` holds the colours and gives one to each space. It follows from the space's id, so it is
  the same on all your computers. If two spaces would get the same one, the second takes the next free colour.
- A colour is set with the CSS variable `--space` on any element, and everything inside follows it. Use the classes
  `bg-space`, `text-space`, `border-space` and `bg-sheet` (white with a little of the colour).
- White text must be readable on every one of these colours: contrast 4.5 or more.
- On the website's own pages `--space` is the brand red, and on the overview of the app it is `ink`.

## Colours

| Class | Value | Use |
|---|---|---|
| `brand` | `#FF4940` | The red square in the logo. Too light for white text |
| `space` (default) | `#D92F26` | Buttons and links outside a space: the brand red, dark enough for white text |
| `ink` | `#12303A` | Text, the sidebar, dark sections |
| `muted` | `#4E6974` | Less important text, on white and on `bg-sheet` |
| `field` | `#7D97A0` | Borders of text boxes and tick boxes |
| `line` | `#D8E3E6` | Thin dividing lines |
| `mist` | `#F1F5F6` | Areas inside white cards |

Red (`red-700`) is for deleting things and errors. Green (`emerald-600`) marks a tab that is open in the browser.
On dark areas add the class `on-ink`, so that the keyboard focus is visible.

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
