# Neo-Brutalism UI Conversion

## Goal
Convert the existing Apple-style UI to modern neo-brutalism while keeping the exact same color palette (`#f5f5f7`, `#007aff`, `#d92d20`, `#e8e8ed`, etc). Changes are CSS/class-only — no logic, routing, or API changes.

## Design Spec (reference for every task below)

| Token             | Current                     | Neo-Brutal                          |
|-------------------|-----------------------------|-------------------------------------|
| `--radius`        | `0.75rem` (12px)            | `4px`                               |
| border-width      | `1px`                       | `2px` containers / `3px` interactive |
| border-color      | `#d2d2d7`                   | `#1d1d1f` (foreground, i.e. black)  |
| box-shadow        | `shadow-sm` (soft blur)     | `4px 4px 0 #1d1d1f` (hard offset)  |
| heading weight    | `font-bold` (700)           | `font-black` (900), `tracking-tight` |
| hover: buttons    | `opacity/90`                | translate `2px,2px`, shadow shrinks to `2px 2px 0`, subtle bg shift |
| hover: cards      | `shadow` (soft)             | translate `2px,2px`, shadow shrinks |
| active: buttons   | none                        | translate `4px,4px`, shadow `0 0 0`  |

## Tasks

- [x] **Task 1: Update CSS design tokens** in [`index.css`](file:///c:/coding/AI-orchestration/frontend/src/index.css)
  - Set `--radius: 4px`
  - Set `--border: #1d1d1f`
  - Set `--input: #1d1d1f`
  - Add a `--shadow-brutal` custom property: `4px 4px 0 #1d1d1f`
  - Add a `--shadow-brutal-sm` custom property: `2px 2px 0 #1d1d1f`
  - Add utility classes for neo-brutalist card (`.brutal-card`), button (`.brutal-btn`), input (`.brutal-input`) with the border/shadow/hover specs from the table
  - Add `font-weight: 900` and `letter-spacing: -0.02em` to `h1`, `h2`, `h3` in base layer
  - Add hover transition utilities: `transition: transform 0.1s, box-shadow 0.1s`
  - → Verify: `npm run dev`, open any page — borders are black, corners are 4px

- [x] **Task 2: Update Header** in [`App.tsx`](file:///c:/coding/AI-orchestration/frontend/src/App.tsx) lines 20-29
  - Replace `border-b` → `border-b-[3px] border-foreground`
  - Header stays flat with solid background: `bg-card`
  - Logo link: add `font-black tracking-tight`
  - Nav links & logout button: apply `.brutal-btn` styling (`border-[2px] border-foreground rounded-[4px] px-2 py-1 shadow-[2px_2px_0_#1d1d1f] hover:translate-x-[1px] hover:translate-y-[1px]`)
  - → Verify: header has 3px black bottom border, logo is extra-bold, logout button has brutalist hover

- [x] **Task 3: Update Auth page** in [`Auth.tsx`](file:///c:/coding/AI-orchestration/frontend/src/pages/Auth.tsx)
  - Card wrapper (line 35): replace `rounded-lg border shadow-sm` → `rounded-[4px] border-[3px] border-foreground shadow-[6px_6px_0_#1d1d1f]`
  - Heading (line 38): add `font-black tracking-tight`
  - Inputs (lines 57-64, 69-76): replace `border rounded-md focus:ring-2 focus:ring-primary/50` → `border-[3px] border-foreground rounded-[4px] focus:ring-0 focus:shadow-[inset_0_0_0_2px_#007aff]`
  - Submit button (lines 79-85): replace `rounded-md hover:bg-primary/90` → `rounded-[4px] border-[3px] border-foreground shadow-[4px_4px_0_#1d1d1f] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#1d1d1f] active:translate-x-[4px] active:translate-y-[4px] active:shadow-none transition-all`
  - Error banner (lines 48-52): add `border-[2px] border-destructive rounded-[4px]`
  - → Verify: auth card casts hard black shadow, inputs have 3px borders, button presses in on click

- [x] **Task 4: Update Dashboard page** in [`Dashboard.tsx`](file:///c:/coding/AI-orchestration/frontend/src/pages/Dashboard.tsx)
  - Page heading `h1` (line 41): add `font-black tracking-tight`
  - "Create Workflow" button: apply brutal button pattern (`border-[3px] border-foreground shadow-[4px_4px_0_#1d1d1f] rounded-[4px]`)
  - Template cards `article` (line 42): replace `rounded-lg border bg-card` → `rounded-[4px] border-[2px] border-foreground bg-card shadow-[4px_4px_0_#1d1d1f] hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#1d1d1f] transition-all`
  - Workflow cards (line 43): replace `rounded-lg border bg-card` → `rounded-[4px] border-[2px] border-foreground bg-card shadow-[4px_4px_0_#1d1d1f]`
  - Empty state dashed box: replace `border-2 border-dashed rounded-xl` → `border-[3px] border-dashed border-foreground rounded-[4px]`
  - Runs table (line 44): replace `rounded-lg border bg-card` → `rounded-[4px] border-[2px] border-foreground bg-card shadow-[4px_4px_0_#1d1d1f]`, table header `bg-muted/40` → `bg-muted border-b-[2px] border-foreground`
  - Template modal (line 46): apply `border-[3px] border-foreground rounded-[4px] shadow-[6px_6px_0_#1d1d1f]` + brutal inputs + buttons
  - → Verify: dashboard cards cast hard shadows, table has black borders, buttons press-in on hover

- [x] **Task 5: Update Builder page** in [`Builder.tsx`](file:///c:/coding/AI-orchestration/frontend/src/pages/Builder.tsx) line 95
  - Builder header: `border-b-[3px] border-foreground`
  - Workflow name input: `border-b-[3px] border-foreground font-black text-lg`
  - "Save draft" / "Publish" / "Run published" buttons: apply brutal button pattern with 3px border and 2px/4px shadows
  - Error banner: add `border-b-[2px] border-destructive`
  - → Verify: builder toolbar has brutalist buttons with press-in hover and 3px bottom border

- [x] **Task 6: Update NodeConfigPanel** in [`NodeConfigPanel.tsx`](file:///c:/coding/AI-orchestration/frontend/src/components/NodeConfigPanel.tsx)
  - Sidebar `aside` (lines 30, 33, 37): `border-l-[3px] border-foreground bg-card`
  - Panel header: `border-b-[2px] border-foreground`, add `font-black`
  - All inputs/selects/textareas: `border-[3px] border-foreground rounded-[4px]`
  - Delete button: `border-[3px] border-destructive rounded-[4px] shadow-[3px_3px_0_#d92d20] hover:translate-x-[1px] hover:translate-y-[1px]`
  - → Verify: sidebar panel has 3px border, inputs look sharp with 4px corners and 3px borders

- [x] **Task 7: Update DagCanvas + CustomWorkflowNode** in [`DagCanvas.tsx`](file:///c:/coding/AI-orchestration/frontend/src/components/DagCanvas.tsx) and [`CustomWorkflowNode.tsx`](file:///c:/coding/AI-orchestration/frontend/src/components/nodes/CustomWorkflowNode.tsx)
  - `DagCanvas.tsx` (line 33): canvas border `border-[3px] border-foreground rounded-[4px]`
  - `DagCanvas.tsx` (lines 51-76): top-left panel `border-[3px] border-foreground rounded-[4px] shadow-[4px_4px_0_#1d1d1f] bg-card`, panel buttons `border-[2px] border-foreground rounded-[4px] shadow-[2px_2px_0_#1d1d1f] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none`
  - `CustomWorkflowNode.tsx` (lines 46-51): node container `rounded-[4px] border-[3px] border-foreground shadow-[4px_4px_0_#1d1d1f] min-w-[150px]`
  - `CustomWorkflowNode.tsx` (lines 27-42): status styling with solid fills and black borders
  - `CustomWorkflowNode.tsx` (lines 53-57, 82-86): handles `border-[2px] border-foreground bg-background`
  - `CustomWorkflowNode.tsx` (line 59): icon wrapper `rounded-[4px] border-[2px] border-foreground bg-muted`
  - → Verify: canvas node cards cast hard 4px shadows with 3px black borders and sharp icon badges

- [x] **Task 8: Update RunDialog** in [`RunDialog.tsx`](file:///c:/coding/AI-orchestration/frontend/src/components/RunDialog.tsx)
  - Modal form container (line 39): `rounded-[4px] border-[3px] border-foreground bg-card p-6 shadow-[6px_6px_0_#1d1d1f]`
  - Title: add `font-black tracking-tight`
  - Textareas (lines 41, 42): `border-[3px] border-foreground rounded-[4px]`
  - Action buttons (line 44): cancel (`border-[3px] border-foreground shadow-[2px_2px_0_#1d1d1f]`), submit (`border-[3px] border-foreground bg-primary shadow-[4px_4px_0_#1d1d1f] hover:translate-x-[2px] hover:translate-y-[2px]`)
  - → Verify: run dialog renders as a solid brutalist modal with hard 6px offset shadow

- [x] **Task 9: Update RunViewer page** in [`RunViewer.tsx`](file:///c:/coding/AI-orchestration/frontend/src/pages/RunViewer.tsx)
  - Header (line 70): `border-b-[3px] border-foreground`
  - Status pill: `bg-muted rounded-[4px] border-[2px] border-foreground shadow-[2px_2px_0_#1d1d1f]`
  - Cancel button: `border-[2px] border-destructive rounded-[4px] shadow-[2px_2px_0_#d92d20] hover:translate-x-[1px] hover:translate-y-[1px]`
  - Node Inspector aside: `border-l-[3px] border-foreground bg-card`
  - Inspector headers: add `font-black`
  - Output / config pre blocks: `rounded-[4px] border-[2px] border-foreground bg-muted`
  - Approve & Reject buttons: `border-[3px] border-foreground shadow-[3px_3px_0_#1d1d1f] hover:translate-x-[1px] hover:translate-y-[1px]`
  - → Verify: RunViewer execution panel and inspector have solid borders and brutalist controls

- [x] **Task 10: Update Tools page** in [`Tools.tsx`](file:///c:/coding/AI-orchestration/frontend/src/pages/Tools.tsx)
  - Heading: add `font-black tracking-tight`
  - Section cards: `rounded-[4px] border-[3px] border-foreground bg-card p-5 shadow-[4px_4px_0_#1d1d1f]`
  - Form inputs & selects: `h-10 w-full rounded-[4px] border-[3px] border-foreground px-3`
  - Submit buttons: `rounded-[4px] border-[3px] border-foreground bg-primary shadow-[4px_4px_0_#1d1d1f] hover:translate-x-[2px] hover:translate-y-[2px]`
  - Credential & tool list items: `divide-y-[2px] divide-foreground`
  - → Verify: tools and credentials management forms are styled with full neo-brutalist tokens

## Done When
- [x] Every page/component uses 4px corners, 2-3px black borders, hard offset shadows
- [x] Headings are weight-900 with tight tracking
- [x] All buttons have press-in hover (translate + shadow shrink)
- [x] Cards have hard offset shadows that respond to hover
- [x] ReactFlow nodes have thick borders + hard shadows + bold status colors
- [x] No visual regressions (all pages render, no overlapping elements, canvas still functional)
- [x] `npm run dev` works without errors

## Notes
- **NO color changes.** The palette stays identical (`#f5f5f7` bg, `#007aff` primary, `#d92d20` destructive, `#e8e8ed` muted).
- **NO logic changes.** No state, routing, API, or TypeScript type changes.
- Uses Tailwind arbitrary values (`border-[3px]`, `shadow-[4px_4px_0_#1d1d1f]`) matching Tailwind 4 in the repo.
