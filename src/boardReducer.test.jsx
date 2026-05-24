import { describe, expect, it } from "vitest";
import { boardReducer, createDefaultBoard } from "./App.jsx";

function createState() {
  return {
    board: createDefaultBoard(),
    undoStack: [],
    redoStack: [],
    notice: null,
  };
}

describe("boardReducer", () => {
  it("creates tasks with required board ordering and supports undo/redo", () => {
    const created = boardReducer(createState(), {
      type: "CREATE_TASK",
      task: {
        title: "Write reducer tests",
        description: "Cover task creation",
        priority: "High",
        assignee: "Aisha Khan",
        status: "todo",
        dueDate: "2026-06-04",
      },
    });

    expect(created.board.tasks["KAN-5"].title).toBe("Write reducer tests");
    expect(created.board.columns.todo).toContain("KAN-5");
    expect(created.undoStack).toHaveLength(1);

    const undone = boardReducer(created, { type: "UNDO" });
    expect(undone.board.tasks["KAN-5"]).toBeUndefined();
    expect(undone.redoStack).toHaveLength(1);

    const redone = boardReducer(undone, { type: "REDO" });
    expect(redone.board.tasks["KAN-5"].assignee).toBe("Aisha Khan");
  });

  it("moves and reorders tasks while keeping status and column order consistent", () => {
    const moved = boardReducer(createState(), {
      type: "MOVE_TASK",
      taskId: "KAN-1",
      toStatus: "inProgress",
      beforeId: "KAN-2",
    });

    expect(moved.board.tasks["KAN-1"].status).toBe("inProgress");
    expect(moved.board.columns.todo).toEqual(["KAN-4"]);
    expect(moved.board.columns.inProgress).toEqual(["KAN-1", "KAN-2"]);

    const reordered = boardReducer(moved, {
      type: "REORDER_STEP",
      taskId: "KAN-2",
      direction: -1,
    });

    expect(reordered.board.columns.inProgress).toEqual(["KAN-2", "KAN-1"]);
  });

  it("commits bulk delete as one undoable action", () => {
    const deleted = boardReducer(createState(), {
      type: "DELETE_TASKS",
      taskIds: ["KAN-1", "KAN-2"],
    });

    expect(deleted.board.tasks["KAN-1"]).toBeUndefined();
    expect(deleted.board.tasks["KAN-2"]).toBeUndefined();
    expect(deleted.undoStack).toHaveLength(1);

    const undone = boardReducer(deleted, { type: "UNDO" });
    expect(undone.board.tasks["KAN-1"].title).toBe("Polish onboarding checklist");
    expect(undone.board.columns.todo).toEqual(["KAN-1", "KAN-4"]);
    expect(undone.board.columns.inProgress).toEqual(["KAN-2"]);
  });
});
