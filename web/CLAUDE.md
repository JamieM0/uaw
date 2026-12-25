# CLAUDE.md - Web Frontend

This file provides guidance to Claude Code (claude.ai/code) when working with the web frontend of the Universal Automation Wiki.

## Frontend Overview

The UAW web frontend is a static site built with vanilla JavaScript and CSS, with no framework and no build step. It serves WorkSpec Studio (`studio.html`, at `/studio` on the live site), the documentation, category browsing, and article rendering.

## Local Development

### Quick Start
```bash
cd web
python -m http.server 8000
```

### Access Points
- **Main site**: http://localhost:8000/
- **WorkSpec Studio**: http://localhost:8000/studio.html (the live site serves it at `/studio`, and `/playground` sends old links there)
- **Documentation**: http://localhost:8000/docs/
- **Categories**: http://localhost:8000/technology/, /manufacturing/, etc.

### Testing Protocol
1. **WorkSpec Studio**: Run `npm run test:studio`. Then open studio.html, open a sample, press Play, change a task, and check the Problems count
2. **Navigation**: Test category navigation and article links
3. **Responsive design**: Check mobile/desktop layouts
4. **JavaScript console**: Verify no errors on page load

## Architecture

### Directory Structure
```
web/
├── assets/
│   ├── css/           # Modular stylesheets
│   ├── js/            # Component-based JavaScript
│   ├── images/        # Logos, icons, SVG graphics
│   ├── static/        # JSON data files for client-side processing
│   └── data/          # Static content data
├── docs/              # Documentation pages
├── [categories]/      # Technology, manufacturing, healthcare, etc.
├── index.html         # Main landing page
├── studio.html        # WorkSpec Studio, served at /studio
└── playground.html    # Sends old links to /studio
```

### CSS Architecture
- **main.css**: Core variables, typography, layout primitives
- **components.css**: Reusable UI components and cards
- **simulation.css**: Simulation player and visualization styles
- **studio/**: WorkSpec Studio only. See below
- **category.css**: Category page layouts and navigation
- **responsive.css**: Mobile-first responsive design

### JavaScript Components
- **studio/**: WorkSpec Studio, as ES modules. See below
- **simulation-viewer.js**: Static simulation rendering for articles
- **tree-viewer.js**: Hierarchical process tree display
- **components.js**: Shared UI utilities and helpers

## Key Features

### WorkSpec Studio
`studio.html` holds the page frame. Link to it as `/studio`, without `.html`. Everything else is drawn by the modules in `assets/js/studio/`.

| Module | Job |
|---|---|
| `app.js` | Starts Studio, draws the frame, and sends each event to its handler |
| `state.js`, `session.js`, `edit-names.js` | What is on screen; the open project, its run, and undo; the name of each edit |
| `shell.js`, `split.js` | The header, toolbar, messages, and playback dock; dragging the dividers |
| `project-store.js` | Projects in a folder, in the browser, or in memory; trust, checkpoints, images |
| `project-files.js`, `directories.js`, `old-projects.js` | The files of a project, how to read and write them, and projects from earlier versions |
| `run.js`, `model.js`, `time-axis.js`, `tracks.js`, `code-scan.js` | One call to the WorkSpec package, and the questions views ask of its result |
| `edit.js`, `bulk-edits.js`, `source-tools.js`, `corrections.js`, `clashes.js` | Edits to the Starting State that change only the affected lines, and the ways out of a Problem |
| `js-text.js`, `js-mistakes.js`, `changes-source.js`, `rules-source.js` | Reading JavaScript as text, finding the line of a mistake in it, and reading and writing the parts of Changes and Constraints that the forms can show |
| `source.js`, `plain-editor.js`, `monaco.js`, `source-diff.js` | The source files as text, the plain editor that shows at once, the code editor that takes over, and comparing versions |
| `wording.js` | Plain words for the package's Problems. The package's own message is always kept beside them |
| `clock.js`, `calendar.js` | The one clock, playback, and time formats |
| `html.js`, `ui.js`, `layers.js`, `events.js`, `field-errors.js` | Safe markup, controls, menus and dialogs, the one event listener, and errors shown at a field |
| `icons.js`, `parts.js`, `pictures.js`, `canvas.js`, `wires.js` | Icons, the drawing of tasks and values, images, the shared canvas, and the lines between cards on it |
| `commands.js` | Every command and shortcut, once |
| `transfer.js`, `upgrade.js`, `custom-rules.js` | Import and export, WorkSpec updates, older custom rules |
| `views/` | One module for each view, inspector panel, and dialog, plus `performers.js` (choosing or naming who does a task), `several.js` (choosing and changing several tasks or objects), `task-picker.js` (the searchable list of tasks), `emoji-picker.js` (the one picker for icons and emoji, in forms, dialogs and the editors), `starting-points.js` (first steps in an empty view), `causes.js` (the task or Generator behind a change), `naming.js` (IDs that follow a name while it is typed), `length-field.js` (a length of time and its unit), `evidence.js` (what broke a rule, as a sentence and a chart), and `look.js` (the Standard and Quiet looks, and the question at the first launch) |

`npm run format` formats all of it with Prettier. `npm run format:check` is part of CI.
To skip formatting commits in blame, run `git config blame.ignoreRevsFile .git-blame-ignore-revs`.

Rules:
- WorkSpec's rules belong to `packages/workspec`. Studio calls the package and never repeats its checks.
- Write markup with the `html` template from `html.js`. It escapes every value. `raw()` is only for Studio's own icons and logo, and a test lists each use.
- Studio is a desktop application. 1024 pixels is the least width, and there is no phone or touch layout. Test at 1024, 1280, 1440, 1920, and 2560.
- Keep it dense. Rows and controls are 28px. Whatever has to be read is 13px: values, field labels, column headings, hints, and sentences. 12px is for what stands beside them, such as counts, units, times on an axis, and names on bars. Nothing is under 12px. No size depends on the window: a larger one shows more rows, columns, or panels.
- Clash Grotesk is a face for titles, so small text needs help: weight 460 (`--regular`), more space between words (`--word-text`), and at least 7:1 contrast on the surface for `--faint`, the weakest colour for text. Names in drawings have a tighter spacing (`--track-name`, `--word-name`), and `textWidth` in `parts.js` measures with the same one.
- There are two looks, Standard and Quiet, each in light and dark. Quiet is the block of token overrides under `[data-look='quiet']` in `tokens.css`. A new colour or shadow needs a value for both. The choice is in `localStorage['workspec-studio-look']`, and `views/look.js` asks for it once at the first launch.
- A setter that cannot use its value calls `refuse()`, and a dialog returns `handle.wrong(field, reason)`. Both put the reason at the field.
- Take colours, sizes, and spacing from `assets/css/studio/tokens.css`. No raw colours elsewhere.
- A performer's hue means who. Red means broken. Everything else is ink.
- After any change to Studio's scripts or styles, run `npm run studio:version -- YYYYMMDDx` to stamp the page. `npm run studio:version -- --check` verifies it, and the tests run that check.

### Studio tests
- `npm run test:studio` runs module tests and the main loop in a browser. Run `npm install` once first. The browser is Playwright's Chromium if you have run `npx playwright install chromium`, or your installed Google Chrome if not.
- `STUDIO_BROWSER=chrome npm run test:studio` always uses Google Chrome. `chromium`, `firefox`, and `webkit` also work, after `npx playwright install` with the same name.
- `packages/workspec` has tests that hold Studio to the package's behaviour. Run `npm test` there as well.

### Content Rendering
- **Category Navigation**: Auto-generated from directory structure
- **Article Pages**: Rendered from backend JSON via Jinja2 templates
- **Persona Filtering**: Client-side filtering based on user type
- **Interactive Elements**: Tabbed content, expandable sections

## Data Files

### Static JSON Assets
- **simulation-library.json**: The sample projects in WorkSpec Studio
- **tutorial-content.json**: The steps of the Studio tutorial

### Generated Content
Articles are generated by the backend pipeline and include embedded simulation data for the JavaScript player to consume.

## External Dependencies

### CDN Resources
- **Google Fonts**: Inter, IBM Plex Sans, Geologica font families. WorkSpec pages, including Studio, use the self-hosted Clash Grotesk. It has no tabular figures, so Studio takes its figures from a small subset of Inter that `scripts/make-figures.py` makes
- **Monaco Editor**: Studio's code editor (`unpkg.com`)
- **Font Awesome**: Icon fonts (if used)

### Graceful Degradation
- External font loading with fallbacks to system fonts
- Studio shows every source in a plain editor at once. Monaco takes over when it arrives, and a slow or blocked CDN leaves the plain editor working
- Core functionality preserved without external resources

## Development Guidelines

### Adding New JavaScript Components
1. Create modular files in `assets/js/`
2. Follow existing naming pattern: `component-name.js`
3. Use revealing module pattern or ES6 classes
4. Include error handling for missing dependencies

### CSS Best Practices
- Use CSS custom properties (variables) defined in `main.css`
- Follow BEM-like naming for component styles (Studio has its own tokens and short class names)
- Mobile-first responsive approach
- Maintain component modularity

## Common Issues

### Monaco Editor Problems
- **Loading failure**: Check CDN availability and network restrictions
- **Syntax highlighting missing**: Verify Monaco loader script execution
- **Editor not initializing**: Check for JavaScript errors in console

### Validation Issues
- **Unexpected Problem**: Rules live in `packages/workspec`. Fix the data or the package, then sync the browser copies
- **Rule missing in the browser**: Run `node packages/workspec/scripts/check-sync.js` from the repository root

### Static File Serving
- **404 errors**: Verify relative paths from current page location
- **CORS issues**: Use proper local server (not file:// protocol)
- **Cache issues**: Use browser dev tools to disable cache during development

## Browser Compatibility

### Minimum Requirements
- ES6+ JavaScript support (modern browsers)
- CSS Grid and Flexbox support
- Fetch API for JSON loading
- Origin private file system and IndexedDB for Studio projects, with memory as the fallback
- File System Access API (Chrome and Edge) for projects in folders

### Testing Targets
- Chrome/Edge (latest)
- Firefox (latest) 
- Safari (latest)
- Mobile browsers (iOS Safari, Chrome Mobile)

## Performance Considerations

### Loading Optimization
- CSS variables for consistent theming without JavaScript
- Monaco loads only when a source is first shown
- Minimal inline styles to prevent layout shift
- Placeholder elements to reserve space during loading

### Runtime Performance  
- Studio runs a project once for each edit, and every view reads that run
- During playback Studio redraws only when a value or task changes, and moves the playhead between
- `patch()` in `ui.js` updates only the parts of the page that differ
- Event delegation for dynamic content

# Crucial Notes
When creating new HTML files or modifying existing ones, you must include this element within the head tag:

```html
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-65XT8ZJM5X"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());

  gtag('config', 'G-65XT8ZJM5X');
</script>
```