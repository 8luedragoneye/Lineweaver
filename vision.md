# Project Vision: Lineweaver

## Goal

Build a lightweight creative tool that lets a user generate, see, play, and manipulate independent melodic lines (polyphony), then send the current state back to an AI for larger structural changes — in a tight, repeatable loop.

## Core Experience

- Generate (or load) multi-voice MIDI / structured note data
- See the lines clearly as independent colored tracks in a simple piano-roll style view
- Play them while watching the lines move
- Make small, direct manipulations (move notes, change duration, mute/solo, transpose a voice, delete/add simple notes)
- Export the current state
- Send the state + a short instruction back to AI → receive an improved or evolved version → re-import and continue

The tool should feel like a direct extension of how the user already hears polyphonic music: lines that rise, fall, cross, appear, disappear, and interact.

## Key Principles

- **Real simple UI** — no feature bloat. Everything should be immediately understandable.
- The individual lines stay relatively simple; interest comes from their interaction.
- Visualization is as important as sound. The user must be able to see the lines the same way they imagine them.
- Fast closed loop between human editing and AI regeneration.
- Start small and stay focused. Prefer a working minimal version over a complete one.

## Preferred Technical Direction

- **Frontend:** React + Vite
- **Audio & MIDI:** Tone.js (and/or @tonejs/midi)
- **Data format:** Simple JSON representation of tracks + notes (easy for both code and AI to read/write)
- **Generation side:** Python (MIDIUtil / mido) + AI for higher-level changes
- Keep the UI deliberately minimal: load, play/pause/loop, piano-roll view, basic note editing, mute/solo, export, “send to AI”

## Out of Scope (for now)

- Complex notation editors
- Full DAW features
- Advanced synthesis or effects chains
- Heavy music-theory rule engines
- Polished production UI

## Success looks like

A user can take a simple multi-voice idea, see and hear the independent lines, make quick visual/tactile changes, send it to AI with a short request (“make the upper voice more decorative and let the bass migrate upward”), get a new version back, and immediately continue playing and shaping it — without friction.
