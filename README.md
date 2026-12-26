# Warboard

A project planner that shows what to do next and what gets delayed when a task slips.

## Features

- Several projects, each with an objective and deadline
- Rename, duplicate and delete projects
- Tasks that can wait for other tasks
- Sortable task list with details, blockers and overdue dates
- Undo for the last deleted task
- Dependency map (with pinch zoom and fit to screen) and timeline
- Best next move: the ready task that helps unlock the most others
- "What if this slips?" simulation
- End-of-day note that greets you on your next visit
- Option to skip weekends
- Dark theme, backup export and import, and CSV export

## Run it

Open `index.html` in a browser. There is nothing to install or build.

## How to use it

1. Set your objective and deadline.
2. Add tasks, using **Waits for** to link them.
3. On the map, click a task once to select it and again to edit it.
4. Select a task, enter the days late and press **What if this slips?**

## Keyboard shortcuts

| Key | Action |
|---|---|
| `N` | Add a task |
| `/` | Search tasks |
| `F` | Fit the map to the screen |

## Your data

Everything is saved in your browser's local storage and is not sent to a server.
Clearing browser data removes it, so use **Export** to keep a backup.
**Import** replaces all current projects with those in the backup.

## Limits

Dates assume you can do unconnected tasks at the same time. You work every day unless
**Skip weekends** is on, and public holidays count as working days.
