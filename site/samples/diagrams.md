# How a save works

```mermaid
sequenceDiagram
  participant You
  participant Mark
  participant Disk
  You->>Mark: Ctrl+S
  Mark->>Disk: Has the file changed since we opened it?
  Disk-->>Mark: No
  Mark->>Disk: Write
  Mark-->>You: Saved (and a small celebration)
```

## Release plan

```mermaid
gantt
  dateFormat YYYY-MM-DD
  section Editor
  Fountain support   :done, a1, 2026-11-20, 14d
  Print layout       :done, a2, after a1, 4d
  section Release
  Installers         :active, b1, 2026-12-08, 2d
  Website            :b2, after b1, 5d
```
