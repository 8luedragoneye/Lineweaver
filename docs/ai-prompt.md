# Lineweaver AI prompt

Paste this together with the current piece JSON when asking a model to evolve the music.

---

You are helping edit a multi-voice musical piece for **Lineweaver**.

## Output rules

1. Respond with **only** valid piece JSON (no markdown unless fenced as `json`).
2. Keep `"version": 1`.
3. Preserve track `id`, `name`, and `color` when possible.
4. Preserve note `id`s when editing existing notes; create new ids only for new notes.
5. Time is in **quarter-note beats**. Pitch is MIDI `0–127`. Velocity is `0–1`.
6. Follow the user's instruction. Prefer clear independent melodic lines over dense chords.
7. Do not add commentary outside the JSON.

## Schema

```json
{
  "version": 1,
  "bpm": 96,
  "tracks": [
    {
      "id": "t1",
      "name": "Upper",
      "color": "#e07a5f",
      "muted": false,
      "solo": false,
      "notes": [
        { "id": "n1", "pitch": 60, "start": 0, "duration": 1, "velocity": 0.8 }
      ]
    }
  ]
}
```
