# TaskSpace Design System

## 🎨 Brand Colors

### Primary
**Color:** `#FF4940` (Red-Orange)
**Token:** `brand-primary`
**CSS Var:** `--color-brand-primary`

**Usage:**
- 🔥 **Hero / Brand color**
- Primary buttons (CTA)
- Active states / Focus rings
- Key highlights (icons, progress bars, important counters)

> **Why:** This is the strongest, most emotional color. It grabs attention and represents action + identity.

---

### Secondary
**Color:** `#565C5E` (Dark Greyish Blue)
**Token:** `brand-secondary`
**CSS Var:** `--color-brand-secondary`

**Usage:**
- 🧠 **Structural / Neutral dark**
- Primary text (Headings, Body)
- Icons (non-active)
- Strong borders
- Navigation labels

> **Why:** Calm, readable, and balances the aggressive primary color. Perfect for text-heavy UI.

---

### Background – Base
**Color:** `#FEFEFE` (Off-White)
**Token:** `brand-bg-base`
**CSS Var:** `--color-brand-bg-base`

**Usage:**
- ☁️ **Main canvas**
- App background
- Cards / Sheets
- Modals

> **Why:** Near-pure white keeps the UI clean without harsh contrast.

---

### Background – Subtle / Surface
**Color:** `#E1E1E0` (Light Grey)
**Token:** `brand-bg-muted`
**CSS Var:** `--color-brand-bg-muted`

**Usage:**
- 🪶 **Layering & separation**
- Secondary backgrounds
- Section dividers / Border lines
- Disabled states
- Input backgrounds
- Alternating table rows

> **Why:** Creates depth without visual noise. Essential for modern dashboards.

---

## 🛠 Technical Implementation

### Tailwind CSS
We use **Tailwind v4** theme variables. You can access these colors using standard Tailwind utility classes:

| Class | Example | Description |
|-------|---------|-------------|
| `text-brand-primary` | <span style="color: #FF4940">Text</span> | Primary brand text |
| `bg-brand-primary` | <div style="width: 20px; height: 20px; background: #FF4940"></div> | Primary brand background |
| `border-brand-primary` | <div style="border: 1px solid #FF4940">Border</div> | Primary brand border |
| `text-brand-secondary` | <span style="color: #565C5E">Text</span> | Secondary / Body text |
| `bg-brand-bg-base` | <div style="width: 20px; height: 20px; background: #FEFEFE; border: 1px solid #ccc"></div> | Main background |
| `bg-brand-bg-muted` | <div style="width: 20px; height: 20px; background: #E1E1E0"></div> | Muted / Secondary background |

### CSS Variables
Defined in `@theme` block:
```css
@theme {
  --color-brand-primary: #FF4940;
  --color-brand-secondary: #565C5E;
  --color-brand-bg-base: #FEFEFE;
  --color-brand-bg-muted: #E1E1E0;
}
```

## 🖼 Assets

### Logos
- **Standard**: `/logo.png` (Use on light/white backgrounds)
- **White/Reverse**: `/logo-white.png` (Use on dark/primary backgrounds)
