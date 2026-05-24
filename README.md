# Mini Jira

A Jira-inspired issue tracker built with React. The app focuses on reliable Kanban behavior, clear state handling, filtered task movement, persistence, and undo/redo.

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

Useful checks:

```bash
npm test
npm run build
```

## Assignment Checklist

- Board view with three columns: Todo, In Progress, and Done.
- Task cards display title, priority, and assignee name.
- Users can create tasks.
- Task title is required.
- Users can edit task details after creation.
- Users can delete tasks.
- Users can move tasks from one column to another.
- Tasks can be reordered inside the same column.
- Board updates immediately after move, reorder, edit, create, and delete.
- Filter tasks by priority.
- Filter tasks by assignee.
- Board state persists after refresh using localStorage.
- Undo is implemented for recent user actions.

## Extra Functionality

- Multi-step undo and redo history, capped at 20 board snapshots.
- Connected Summary, List, Board, and Timeline tabs backed by the same task state.
- List view supports real row selection, select-all visible rows, bulk move, and bulk delete.
- Bulk actions are committed as one undoable transaction.
- Inline status and priority updates from the List view.
- Inline status updates from the Timeline view.
- Board search across issue key, title, description, and assignee.
- URL hash deep links for views, such as `/#list` and `/#timeline`.
- Collapsible Jira-style sidebar with persisted preference.
- Reducer tests covering create, move/reorder, bulk delete, undo, and redo behavior.

## Approach

The board state is normalized:

- `tasks`: task details keyed by issue id.
- `columns`: ordered task id arrays for each workflow status.

This makes movement reliable because changing a task's position only updates ordered id arrays and the task's status. Filters are derived views over the board; they never mutate the underlying columns. That keeps filtered drag-and-drop, filtered delete, and undo behavior predictable.

All mutating actions go through the reducer. The reducer stores bounded undo/redo snapshots for recent user actions, and redo is cleared after a new mutation. localStorage persists the board itself, while undo/redo history stays in memory.

## Edge Cases Handled

- Quick consecutive moves are handled as reducer transactions.
- Empty columns render a create/drop target.
- Filtering does not destroy hidden task order.
- Editing and immediately moving a task updates the same normalized task record.
- Deleting while filters are active only removes the selected/visible target tasks.
- Bulk move and bulk delete can be undone in one step.

## Trade-Offs

- Native HTML drag-and-drop keeps dependencies small, but browser-level drag testing would be a useful next step.
- Undo/redo history is intentionally in memory, not localStorage, so refresh restores the board but not the undo stack.
- Data is browser-local rather than backed by an API.

## With More Time

- Add Playwright coverage for drag-and-drop and filtered movement flows.
- Add keyboard-first drag/reorder interactions with richer screen reader announcements.
- Add labels, comments, and activity history per task.
- Sync board state with a backend API and support multiple projects.
