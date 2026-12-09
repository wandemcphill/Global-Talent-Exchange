# GTEX Tooling Readiness Report

**Updated:** 2026-12-09  
**Branch:** `gtex/autonomous-product-experience-overhaul`  
**Environment:** Windows 10 (`win32 10.0.19045`), PowerShell

## Summary Classification

| Tool / Integration | Type | Status | Evidence / Notes |
| --- | --- | --- | --- |
| **Node.js & npm** | CLI Runtime | **Installed & Tested** | `node v24.13.0` (`C:\Program Files\nodejs\node.exe`), `npm 11.6.2`. |
| **Python** | CLI Runtime | **Installed** | `C:\Python314\python.exe`. |
| **GitHub CLI (`gh`)** | CLI Tool | **Installed** | `C:\Users\ayomc\AppData\Local\gh\bin\gh.exe`. |
| **Impeccable** | Cursor Plugin / Agent Skill | **Installed & Available** | Present in Cursor plugin cache (`impeccable` skill). Used as primary visual quality authority. |
| **UI/UX Pro Max** | Cursor Plugin / Agent Skill | **Installed & Available** | Present in Cursor plugin cache (`ui-ux-pro-max`, `design`, `design-system`, `ui-styling` skills). |
| **shadcn/ui** | React Component Foundation | **Installed in Repo** | Full `@radix-ui/react-*` suite + `tailwindcss 3.4.17` + `class-variance-authority` + `tailwind-merge` in `frontend/react-shell/package.json`. |
| **Figma MCP (`plugin-figma-figma`)** | MCP Server | **Connected & Tested (Read-Only)** | `whoami` succeeded as `vidzimedialtd` (`starter` tier, `View` seat). Read/inspect tools available; write/edit operations require a paid/edit seat. |
| **Cursor IDE Browser MCP (`cursor-ide-browser`)** | MCP Server (Browser + CDP) | **Connected & Tested** | `browser_tabs list` succeeded. Provides full browser navigation, interaction, screenshots, accessibility snapshots, AND raw Chrome DevTools Protocol (`browser_cdp`). |
| **Context7** | Cursor Plugin / Agent Skill | **Installed (Rule/Skill)** | Rule and skill present in Cursor plugin cache; no active Context7 MCP namespace exposed in current session. |
| **Playwright MCP (`@playwright/mcp`)** | Cursor Plugin / MCP | **Unavailable (User Action Required)** | Not currently exposed in active MCP catalog; `cursor-ide-browser` covers live browser automation & screenshots in the interim. Install via `/add-plugin playwright`. |
| **Chrome DevTools MCP** | Cursor Plugin / MCP | **Unavailable (User Action Required)** | Not exposed as standalone MCP; `cursor-ide-browser`'s `browser_cdp` provides direct CDP diagnostics in the interim. Install via `/add-plugin devtools-for-agents`. |
| **Blender + `mcp-for-blender`** | Desktop App + MCP | **Unavailable (User Action Required)** | `blender` not found on PATH or `C:\Program Files\Blender Foundation`; `uv`/`uvx` not installed. Existing 59 `.glb` assets in `frontend/react-shell/public/` are used until Blender + `uv` are installed. |
| **glTF Transform (`@gltf-transform/cli`)** | CLI Utility | **Not Installed** | Not found on PATH. Can be installed globally via `npm install --global @gltf-transform/cli`. |
| **Khronos glTF Validator (`gltf-validator`)** | npm Dev Dependency | **Not Installed** | Not yet in `frontend/react-shell/package.json`. |
| **Mobbin / Refero / Magic Patterns** | External Design Tools | **Not Exposed as MCP** | No MCP server exposed in current session; design research proceeds via Impeccable + UI/UX Pro Max + Figma read access. |
| **3D Mesh Viewer (AssetToolLabs)** | Editor Extension | **Not Verifiable via CLI** | Optional IDE extension; not an MCP server. |
| **Spector.js** | Chrome Extension | **Browser Extension (Manual)** | Installed in user Chrome profile if needed; not an MCP server. |

## User Actions Required (Optional Unblocks)
1. **Blender 3D authoring:** Install Blender (`C:\Program Files\Blender Foundation`) and `uv` (`winget install --id=astral-sh.uv -e`), then run `uvx mcp-for-blender setup` and enable the add-on inside Blender.
2. **Playwright & Chrome DevTools MCPs:** Run `/add-plugin playwright` and `/add-plugin devtools-for-agents` in Cursor if standalone MCP servers are desired alongside `cursor-ide-browser`.
3. **Figma write access:** Upgrade seat from `View` if pushing designs back to Figma is required.
