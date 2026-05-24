import { useEffect, useMemo, useReducer, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bell,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  ClipboardList,
  Filter,
  GripVertical,
  Home,
  LayoutGrid,
  List,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  Table2,
  Trash2,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";

const STORAGE_KEY = "mini-jira-board-v1";
const SIDEBAR_STORAGE_KEY = "mini-jira-sidebar-collapsed-v1";
const HISTORY_LIMIT = 20;

const STATUSES = [
  { id: "todo", label: "Todo", heading: "TO DO" },
  { id: "inProgress", label: "In Progress", heading: "IN PROGRESS" },
  { id: "done", label: "Done", heading: "DONE" },
];

const STATUS_BY_ID = Object.fromEntries(
  STATUSES.map((status) => [status.id, status]),
);

const PRIORITIES = [
  { id: "Low", label: "Low" },
  { id: "Medium", label: "Medium" },
  { id: "High", label: "High" },
];

const VIEW_TABS = [
  { id: "summary", label: "Summary", icon: LayoutGrid },
  { id: "list", label: "List", icon: Table2 },
  { id: "board", label: "Board", icon: ClipboardList },
  { id: "timeline", label: "Timeline", icon: CalendarDays },
];

const DEFAULT_ASSIGNEES = [
  "Anurag Sati",
  "Priya Sharma",
  "Rohan Mehta",
  "Neha Rao",
  "Aisha Khan",
];

function createDefaultBoard() {
  const tasks = {
    "KAN-1": {
      id: "KAN-1",
      title: "Polish onboarding checklist",
      description: "Tighten the empty states and first-run checklist copy.",
      priority: "High",
      assignee: "Anurag Sati",
      status: "todo",
      dueDate: "2026-05-26",
      createdAt: "2026-05-21T08:30:00.000Z",
      updatedAt: "2026-05-21T08:30:00.000Z",
    },
    "KAN-2": {
      id: "KAN-2",
      title: "Fix login loading state",
      description: "Keep the submit button stable during fast retries.",
      priority: "Medium",
      assignee: "Priya Sharma",
      status: "inProgress",
      dueDate: "2026-05-31",
      createdAt: "2026-05-21T09:00:00.000Z",
      updatedAt: "2026-05-21T09:00:00.000Z",
    },
    "KAN-3": {
      id: "KAN-3",
      title: "Ship project sidebar collapse",
      description: "Persist compact navigation preference per browser.",
      priority: "Low",
      assignee: "Rohan Mehta",
      status: "done",
      dueDate: "2026-05-24",
      createdAt: "2026-05-21T09:45:00.000Z",
      updatedAt: "2026-05-21T09:45:00.000Z",
    },
    "KAN-4": {
      id: "KAN-4",
      title: "QA board drag interactions",
      description: "Check reorder behavior with filters enabled.",
      priority: "High",
      assignee: "Neha Rao",
      status: "todo",
      dueDate: "2026-06-02",
      createdAt: "2026-05-21T10:00:00.000Z",
      updatedAt: "2026-05-21T10:00:00.000Z",
    },
  };

  return {
    tasks,
    columns: {
      todo: ["KAN-1", "KAN-4"],
      inProgress: ["KAN-2"],
      done: ["KAN-3"],
    },
    nextNumber: 5,
  };
}

// The persisted board is normalized, but this guard keeps older or partial
// localStorage data from breaking ordering, status, or issue-id generation.
function normalizeBoard(board) {
  if (!board || typeof board !== "object") {
    return createDefaultBoard();
  }

  const tasks = board.tasks && typeof board.tasks === "object" ? board.tasks : {};
  const columns = {};
  const assignedTaskIds = new Set();

  STATUSES.forEach((status) => {
    const ids = Array.isArray(board.columns?.[status.id])
      ? board.columns[status.id]
      : [];
    columns[status.id] = ids.filter((id) => {
      const valid = Boolean(tasks[id]) && !assignedTaskIds.has(id);
      if (valid) assignedTaskIds.add(id);
      return valid;
    });
  });

  Object.values(tasks).forEach((task) => {
    if (!assignedTaskIds.has(task.id)) {
      const status = STATUS_BY_ID[task.status] ? task.status : "todo";
      columns[status].push(task.id);
      assignedTaskIds.add(task.id);
    }
  });

  return {
    tasks,
    columns,
    nextNumber: Number.isInteger(board.nextNumber)
      ? board.nextNumber
      : Object.keys(tasks).length + 1,
  };
}

function loadInitialBoard() {
  if (typeof window === "undefined") return createDefaultBoard();

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? normalizeBoard(JSON.parse(saved)) : createDefaultBoard();
  } catch {
    return createDefaultBoard();
  }
}

function loadSidebarCollapsed() {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
}

function loadInitialView() {
  if (typeof window === "undefined") return "board";
  const view = window.location.hash.replace("#", "");
  return VIEW_TABS.some((tab) => tab.id === view) ? view : "board";
}

function nowIso() {
  return new Date().toISOString();
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function daysUntil(value) {
  const dueDate = parseDate(value);
  if (!dueDate) return null;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((dueDate.getTime() - today.getTime()) / 86400000);
}

function arraysEqual(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

// Core movement primitive. It removes the task from every column first, then
// inserts it into the destination, which keeps rapid cross-column moves atomic.
function moveTask(board, taskId, toStatus, beforeId = null) {
  const task = board.tasks[taskId];
  if (!task || !STATUS_BY_ID[toStatus] || beforeId === taskId) return board;

  const nextColumns = {};
  STATUSES.forEach((status) => {
    nextColumns[status.id] = board.columns[status.id].filter((id) => id !== taskId);
  });

  const destinationIds = [...nextColumns[toStatus]];
  const insertionIndex = beforeId ? destinationIds.indexOf(beforeId) : destinationIds.length;
  destinationIds.splice(insertionIndex >= 0 ? insertionIndex : destinationIds.length, 0, taskId);
  nextColumns[toStatus] = destinationIds;

  if (task.status === toStatus && arraysEqual(board.columns[toStatus], destinationIds)) {
    return board;
  }

  return {
    ...board,
    tasks: {
      ...board.tasks,
      [taskId]: {
        ...task,
        status: toStatus,
        updatedAt: nowIso(),
      },
    },
    columns: nextColumns,
  };
}

function reorderByStep(board, taskId, direction) {
  const task = board.tasks[taskId];
  if (!task) return board;

  const ids = board.columns[task.status];
  const currentIndex = ids.indexOf(taskId);
  const nextIndex = currentIndex + direction;

  if (currentIndex < 0 || nextIndex < 0 || nextIndex >= ids.length) {
    return board;
  }

  const nextIds = [...ids];
  [nextIds[currentIndex], nextIds[nextIndex]] = [
    nextIds[nextIndex],
    nextIds[currentIndex],
  ];

  return {
    ...board,
    tasks: {
      ...board.tasks,
      [taskId]: { ...task, updatedAt: nowIso() },
    },
    columns: {
      ...board.columns,
      [task.status]: nextIds,
    },
  };
}

// Every mutating reducer action goes through commit so undo/redo, toast copy,
// and redo invalidation stay consistent across single and bulk operations.
function commit(state, nextBoard, label) {
  if (nextBoard === state.board) return state;

  return {
    board: nextBoard,
    undoStack: [{ board: state.board, label }, ...state.undoStack].slice(0, HISTORY_LIMIT),
    redoStack: [],
    notice: {
      id: Date.now(),
      label,
    },
  };
}

function boardReducer(state, action) {
  switch (action.type) {
    case "CREATE_TASK": {
      const id = `KAN-${state.board.nextNumber}`;
      const status = STATUS_BY_ID[action.task.status] ? action.task.status : "todo";
      const task = {
        id,
        title: action.task.title.trim(),
        description: action.task.description.trim(),
        priority: action.task.priority,
        assignee: action.task.assignee.trim() || "Unassigned",
        status,
        dueDate: action.task.dueDate,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };

      const nextBoard = {
        ...state.board,
        tasks: {
          ...state.board.tasks,
          [id]: task,
        },
        columns: {
          ...state.board.columns,
          [status]: [...state.board.columns[status], id],
        },
        nextNumber: state.board.nextNumber + 1,
      };

      return commit(state, nextBoard, `Created ${id}`);
    }

    case "UPDATE_TASK": {
      const currentTask = state.board.tasks[action.taskId];
      if (!currentTask) return state;

      const nextStatus = STATUS_BY_ID[action.task.status]
        ? action.task.status
        : currentTask.status;
      const updatedTask = {
        ...currentTask,
        title: action.task.title.trim(),
        description: action.task.description.trim(),
        priority: action.task.priority,
        assignee: action.task.assignee.trim() || "Unassigned",
        status: nextStatus,
        dueDate: action.task.dueDate,
        updatedAt: nowIso(),
      };

      let nextColumns = state.board.columns;
      if (currentTask.status !== nextStatus) {
        nextColumns = {};
        STATUSES.forEach((status) => {
          nextColumns[status.id] = state.board.columns[status.id].filter(
            (id) => id !== action.taskId,
          );
        });
        nextColumns[nextStatus] = [...nextColumns[nextStatus], action.taskId];
      }

      const nextBoard = {
        ...state.board,
        tasks: {
          ...state.board.tasks,
          [action.taskId]: updatedTask,
        },
        columns: nextColumns,
      };

      return commit(state, nextBoard, `Updated ${action.taskId}`);
    }

    case "DELETE_TASK": {
      if (!state.board.tasks[action.taskId]) return state;

      const { [action.taskId]: deletedTask, ...remainingTasks } = state.board.tasks;
      const nextColumns = {};

      STATUSES.forEach((status) => {
        nextColumns[status.id] = state.board.columns[status.id].filter(
          (id) => id !== action.taskId,
        );
      });

      return commit(
        state,
        {
          ...state.board,
          tasks: remainingTasks,
          columns: nextColumns,
        },
        `Deleted ${deletedTask.id}`,
      );
    }

    case "DELETE_TASKS": {
      const taskIds = action.taskIds.filter((taskId) => state.board.tasks[taskId]);
      if (!taskIds.length) return state;

      const idsToDelete = new Set(taskIds);
      const remainingTasks = Object.fromEntries(
        Object.entries(state.board.tasks).filter(([taskId]) => !idsToDelete.has(taskId)),
      );
      const nextColumns = {};

      STATUSES.forEach((status) => {
        nextColumns[status.id] = state.board.columns[status.id].filter(
          (id) => !idsToDelete.has(id),
        );
      });

      return commit(
        state,
        {
          ...state.board,
          tasks: remainingTasks,
          columns: nextColumns,
        },
        `Deleted ${taskIds.length} task${taskIds.length === 1 ? "" : "s"}`,
      );
    }

    case "MOVE_TASK": {
      const task = state.board.tasks[action.taskId];
      if (!task) return state;

      const nextBoard = moveTask(
        state.board,
        action.taskId,
        action.toStatus,
        action.beforeId,
      );

      return commit(
        state,
        nextBoard,
        `Moved ${task.id} to ${STATUS_BY_ID[action.toStatus]?.label ?? "column"}`,
      );
    }

    case "MOVE_TASKS": {
      const taskIds = action.taskIds.filter((taskId) => state.board.tasks[taskId]);
      if (!taskIds.length || !STATUS_BY_ID[action.toStatus]) return state;

      const nextBoard = taskIds.reduce(
        (board, taskId) => moveTask(board, taskId, action.toStatus),
        state.board,
      );

      return commit(
        state,
        nextBoard,
        `Moved ${taskIds.length} task${taskIds.length === 1 ? "" : "s"} to ${STATUS_BY_ID[action.toStatus].label}`,
      );
    }

    case "MOVE_STATUS": {
      const task = state.board.tasks[action.taskId];
      if (!task) return state;

      const currentIndex = STATUSES.findIndex((status) => status.id === task.status);
      const nextStatus = STATUSES[currentIndex + action.direction];
      if (!nextStatus) return state;

      const nextBoard = moveTask(state.board, action.taskId, nextStatus.id);
      return commit(state, nextBoard, `Moved ${task.id} to ${nextStatus.label}`);
    }

    case "REORDER_STEP": {
      const task = state.board.tasks[action.taskId];
      const nextBoard = reorderByStep(state.board, action.taskId, action.direction);
      return commit(state, nextBoard, `Reordered ${task?.id ?? "task"}`);
    }

    case "UNDO": {
      const [previous, ...remainingUndoStack] = state.undoStack;
      if (!previous) return state;

      return {
        board: previous.board,
        undoStack: remainingUndoStack,
        redoStack: [{ board: state.board, label: previous.label }, ...state.redoStack].slice(0, HISTORY_LIMIT),
        notice: {
          id: Date.now(),
          label: `Undid: ${previous.label}`,
        },
      };
    }

    case "REDO": {
      const [next, ...remainingRedoStack] = state.redoStack;
      if (!next) return state;

      return {
        board: next.board,
        undoStack: [{ board: state.board, label: next.label }, ...state.undoStack].slice(0, HISTORY_LIMIT),
        redoStack: remainingRedoStack,
        notice: {
          id: Date.now(),
          label: `Redid: ${next.label}`,
        },
      };
    }

    case "CLEAR_NOTICE": {
      if (state.notice?.id !== action.noticeId) return state;
      return { ...state, notice: null };
    }

    default:
      return state;
  }
}

function initials(name) {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDueDate(value) {
  if (!value) return "No date";

  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

function formatDateTime(value) {
  if (!value) return "No date";

  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function App() {
  const [state, dispatch] = useReducer(boardReducer, undefined, () => ({
    board: loadInitialBoard(),
    undoStack: [],
    redoStack: [],
    notice: null,
  }));
  const [filters, setFilters] = useState({
    search: "",
    priority: "all",
    assignee: "all",
  });
  const [activeView, setActiveView] = useState(loadInitialView);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(loadSidebarCollapsed);
  const [modal, setModal] = useState(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState(() => new Set());
  const [draggingId, setDraggingId] = useState(null);
  const [dropHint, setDropHint] = useState(null);

  const { board } = state;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(board));
    } catch {
      // Local storage can be unavailable in private or restricted browser contexts.
    }
  }, [board]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SIDEBAR_STORAGE_KEY,
        String(sidebarCollapsed),
      );
    } catch {
      // Local storage can be unavailable in private or restricted browser contexts.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (window.location.hash !== `#${activeView}`) {
      window.history.replaceState(null, "", `#${activeView}`);
    }
  }, [activeView]);

  useEffect(() => {
    if (!state.notice) return undefined;

    const timeoutId = window.setTimeout(() => {
      dispatch({ type: "CLEAR_NOTICE", noticeId: state.notice.id });
    }, 4200);

    return () => window.clearTimeout(timeoutId);
  }, [state.notice]);

  const assignees = useMemo(() => {
    const names = new Set(DEFAULT_ASSIGNEES);
    Object.values(board.tasks).forEach((task) => {
      if (task.assignee) names.add(task.assignee);
    });
    return Array.from(names).sort((left, right) => left.localeCompare(right));
  }, [board.tasks]);

  const activeFilterCount = [
    filters.search.trim(),
    filters.priority !== "all",
    filters.assignee !== "all",
  ].filter(Boolean).length;

  // Filters derive visible ids only; they never mutate the column arrays.
  // This is what keeps drag, delete, and undo correct while filters are active.
  const filteredColumns = useMemo(() => {
    const query = filters.search.trim().toLowerCase();

    return Object.fromEntries(
      STATUSES.map((status) => {
        const ids = board.columns[status.id].filter((id) => {
          const task = board.tasks[id];
          if (!task) return false;

          const searchable = `${task.id} ${task.title} ${task.description} ${task.assignee}`.toLowerCase();
          return (
            (!query || searchable.includes(query)) &&
            (filters.priority === "all" || task.priority === filters.priority) &&
            (filters.assignee === "all" || task.assignee === filters.assignee)
          );
        });

        return [status.id, ids];
      }),
    );
  }, [board, filters]);

  const visibleTasks = useMemo(
    () =>
      STATUSES.flatMap((status) =>
        filteredColumns[status.id]
          .map((taskId) => board.tasks[taskId])
          .filter(Boolean),
      ),
    [board.tasks, filteredColumns],
  );
  const visibleTaskIds = useMemo(
    () => visibleTasks.map((task) => task.id),
    [visibleTasks],
  );

  const selectedTask = modal?.type === "edit" ? board.tasks[modal.taskId] : null;

  // Selection is scoped to visible rows so bulk actions cannot affect tasks
  // that disappeared after a filter/search change.
  useEffect(() => {
    const visibleIds = new Set(visibleTaskIds);
    setSelectedTaskIds((current) => {
      const next = new Set([...current].filter((taskId) => visibleIds.has(taskId)));
      return next.size === current.size ? current : next;
    });
  }, [visibleTaskIds]);

  function updateFilter(name, value) {
    setFilters((current) => ({ ...current, [name]: value }));
  }

  function resetFilters() {
    setFilters({ search: "", priority: "all", assignee: "all" });
  }

  function openCreateModal(status = "todo") {
    setModal({ type: "create", status });
  }

  function openEditModal(taskId) {
    setModal({ type: "edit", taskId });
  }

  function handleSubmitTask(task) {
    if (modal?.type === "edit") {
      dispatch({ type: "UPDATE_TASK", taskId: modal.taskId, task });
    } else {
      dispatch({ type: "CREATE_TASK", task });
    }

    setModal(null);
  }

  function updateTaskStatus(taskId, status) {
    dispatch({ type: "MOVE_TASK", taskId, toStatus: status, beforeId: null });
  }

  function updateTaskPriority(taskId, priority) {
    const task = board.tasks[taskId];
    if (!task) return;

    dispatch({
      type: "UPDATE_TASK",
      taskId,
      task: {
        title: task.title,
        description: task.description,
        priority,
        assignee: task.assignee,
        status: task.status,
        dueDate: task.dueDate,
      },
    });
  }

  function toggleTaskSelection(taskId) {
    setSelectedTaskIds((current) => {
      const next = new Set(current);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  }

  function toggleAllVisibleTasks() {
    setSelectedTaskIds((current) => {
      const allVisibleSelected =
        visibleTaskIds.length > 0 && visibleTaskIds.every((taskId) => current.has(taskId));

      if (allVisibleSelected) {
        return new Set();
      }

      return new Set(visibleTaskIds);
    });
  }

  function clearSelection() {
    setSelectedTaskIds(new Set());
  }

  function bulkMoveSelected(status) {
    const taskIds = [...selectedTaskIds].filter((taskId) => board.tasks[taskId]);
    if (!taskIds.length) return;

    dispatch({ type: "MOVE_TASKS", taskIds, toStatus: status });
    clearSelection();
  }

  function bulkDeleteSelected() {
    const taskIds = [...selectedTaskIds].filter((taskId) => board.tasks[taskId]);
    if (!taskIds.length) return;

    dispatch({ type: "DELETE_TASKS", taskIds });
    clearSelection();
  }

  function getDraggedId(event) {
    return draggingId || event.dataTransfer.getData("text/plain");
  }

  function handleDragStart(event, taskId) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", taskId);
    setDraggingId(taskId);
  }

  function finishDrag() {
    setDraggingId(null);
    setDropHint(null);
  }

  function getBeforeId(statusId, overId, position) {
    if (!overId) return null;
    if (position === "before") return overId;

    // When filtered, insert before the next visible card rather than the next
    // raw column item; hidden tasks keep their relative order.
    const visibleIds = filteredColumns[statusId];
    const nextVisibleId = visibleIds[visibleIds.indexOf(overId) + 1];
    return nextVisibleId ?? null;
  }

  function handleCardDragOver(event, statusId, overId) {
    if (!draggingId) return;

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";

    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    setDropHint({ statusId, overId, position });
  }

  function handleCardDrop(event, statusId, overId) {
    const taskId = getDraggedId(event);
    if (!taskId) return;

    event.preventDefault();
    event.stopPropagation();

    dispatch({
      type: "MOVE_TASK",
      taskId,
      toStatus: statusId,
      beforeId: getBeforeId(statusId, overId, dropHint?.position ?? "after"),
    });
    finishDrag();
  }

  function handleColumnDragOver(event, statusId) {
    if (!draggingId || event.target.closest(".task-card")) return;

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropHint({ statusId, overId: null, position: "end" });
  }

  function handleColumnDrop(event, statusId) {
    const taskId = getDraggedId(event);
    if (!taskId || event.target.closest(".task-card")) return;

    event.preventDefault();

    dispatch({
      type: "MOVE_TASK",
      taskId,
      toStatus: statusId,
      beforeId: null,
    });
    finishDrag();
  }

  return (
    <div className={`jira-shell ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed((current) => !current)}
      />
      <main className="workspace">
        <TopBar
          search={filters.search}
          onSearchChange={(value) => updateFilter("search", value)}
          onCreate={() => openCreateModal("todo")}
        />
        <ProjectHeader activeView={activeView} onViewChange={setActiveView} />
        <BoardToolbar
          activeView={activeView}
          filters={filters}
          assignees={assignees}
          activeFilterCount={activeFilterCount}
          undoCount={state.undoStack.length}
          redoCount={state.redoStack.length}
          onCreate={() => openCreateModal("todo")}
          onFilterChange={updateFilter}
          onResetFilters={resetFilters}
          onUndo={() => dispatch({ type: "UNDO" })}
          onRedo={() => dispatch({ type: "REDO" })}
        />
        {activeView === "summary" && (
          <SummaryView
            board={board}
            visibleTasks={visibleTasks}
            activeFilterCount={activeFilterCount}
            onViewChange={setActiveView}
            onEdit={openEditModal}
          />
        )}

        {activeView === "list" && (
          <ListView
            tasks={visibleTasks}
            selectedTaskIds={selectedTaskIds}
            activeFilterCount={activeFilterCount}
            onToggleTask={toggleTaskSelection}
            onToggleAll={toggleAllVisibleTasks}
            onClearSelection={clearSelection}
            onBulkMove={bulkMoveSelected}
            onBulkDelete={bulkDeleteSelected}
            onEdit={openEditModal}
            onDelete={(taskId) => dispatch({ type: "DELETE_TASK", taskId })}
            onStatusChange={updateTaskStatus}
            onPriorityChange={updateTaskPriority}
          />
        )}

        {activeView === "board" && (
          <BoardView
            board={board}
            filteredColumns={filteredColumns}
            activeFilterCount={activeFilterCount}
            draggingId={draggingId}
            dropHint={dropHint}
            onCreate={openCreateModal}
            onEdit={openEditModal}
            onDelete={(taskId) => dispatch({ type: "DELETE_TASK", taskId })}
            onMoveStatus={(taskId, direction) =>
              dispatch({ type: "MOVE_STATUS", taskId, direction })
            }
            onReorder={(taskId, direction) =>
              dispatch({ type: "REORDER_STEP", taskId, direction })
            }
            onDragStart={handleDragStart}
            onDragEnd={finishDrag}
            onCardDragOver={handleCardDragOver}
            onCardDrop={handleCardDrop}
            onColumnDragOver={handleColumnDragOver}
            onColumnDrop={handleColumnDrop}
          />
        )}

        {activeView === "timeline" && (
          <TimelineView
            tasks={visibleTasks}
            activeFilterCount={activeFilterCount}
            onEdit={openEditModal}
            onStatusChange={updateTaskStatus}
          />
        )}
      </main>

      {modal && (
        <TaskModal
          mode={modal.type}
          task={selectedTask}
          defaultStatus={modal.status ?? selectedTask?.status ?? "todo"}
          assignees={assignees}
          onClose={() => setModal(null)}
          onSubmit={handleSubmitTask}
        />
      )}

      {state.notice && (
        <div className="toast" role="status">
          <span>{state.notice.label}</span>
          {state.undoStack.length > 0 && (
            <button type="button" onClick={() => dispatch({ type: "UNDO" })}>
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Sidebar({ collapsed, onToggle }) {
  return (
    <aside className="sidebar">
      <div className="brand-row">
        <div className="app-switcher" aria-hidden="true">
          <LayoutGrid size={17} />
        </div>
        <div className="jira-logo" aria-hidden="true">
          <CheckSquare size={18} />
        </div>
        <strong>Jira</strong>
        <button
          className="icon-button subtle sidebar-collapse"
          type="button"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={onToggle}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
      </div>

      <nav className="side-nav" aria-label="Main navigation">
        <NavItem icon={<Home size={17} />} label="For you" />
        <NavItem icon={<ClipboardList size={17} />} label="Recent" />
        <NavItem icon={<Star size={17} />} label="Starred" />
        <NavItem icon={<Sparkles size={17} />} label="Apps" />
        <NavItem icon={<List size={17} />} label="Plans" />
        <NavItem icon={<UsersRound size={17} />} label="Spaces" />
      </nav>

      <div className="nav-section">
        <span>Recent</span>
        <NavItem active icon={<div className="project-mini-icon" />} label="My Software Team" />
        <NavItem icon={<List size={17} />} label="More spaces" />
      </div>

      <div className="nav-section">
        <span>Project</span>
        <NavItem icon={<Filter size={17} />} label="Filters" />
        <NavItem icon={<Table2 size={17} />} label="Dashboards" />
        <NavItem icon={<UsersRound size={17} />} label="Teams" />
        <NavItem icon={<SlidersHorizontal size={17} />} label="Customize sidebar" />
      </div>
    </aside>
  );
}

function NavItem({ icon, label, active = false }) {
  return (
    <button className={`nav-item ${active ? "active" : ""}`} type="button">
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

function TopBar({ search, onSearchChange, onCreate }) {
  return (
    <header className="top-bar">
      <label className="global-search">
        <Search size={18} />
        <input
          type="search"
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search issues"
          aria-label="Search issues"
        />
      </label>
      <button className="primary-button" type="button" onClick={onCreate}>
        <Plus size={18} />
        Create
      </button>
      <div className="top-actions">
        <button className="plan-button" type="button">
          <Sparkles size={16} />
          See plans
        </button>
        <button className="icon-button subtle" type="button" title="Notifications">
          <Bell size={17} />
        </button>
        <button className="icon-button subtle" type="button" title="Settings">
          <Settings size={17} />
        </button>
        <span className="user-orb" aria-label="Anurag Sati">
          AS
        </span>
      </div>
    </header>
  );
}

function ProjectHeader({ activeView, onViewChange }) {
  return (
    <section className="project-header">
      <span className="eyebrow">Spaces</span>
      <div className="project-title-row">
        <div className="project-icon" aria-hidden="true">
          <CheckSquare size={18} />
        </div>
        <h1>My Software Team</h1>
        <button className="icon-button subtle" type="button" title="Invite">
          <UserRound size={17} />
        </button>
        <button className="icon-button subtle" type="button" title="More actions">
          <MoreHorizontal size={17} />
        </button>
      </div>

      <div className="tabs-row" role="tablist" aria-label="Project views">
        {VIEW_TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <Tab
              key={tab.id}
              icon={<Icon size={16} />}
              label={tab.label}
              active={activeView === tab.id}
              onClick={() => onViewChange(tab.id)}
            />
          );
        })}
      </div>
    </section>
  );
}

function Tab({ icon, label, active = false, onClick }) {
  return (
    <button
      className={`tab ${active ? "active" : ""}`}
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
  );
}

function BoardToolbar({
  activeView,
  filters,
  assignees,
  activeFilterCount,
  undoCount,
  redoCount,
  onCreate,
  onFilterChange,
  onResetFilters,
  onUndo,
  onRedo,
}) {
  const activeLabel =
    VIEW_TABS.find((tab) => tab.id === activeView)?.label.toLowerCase() ?? "board";

  return (
    <div className="board-toolbar">
      <label className="board-search">
        <Search size={17} />
        <input
          type="search"
          value={filters.search}
          onChange={(event) => onFilterChange("search", event.target.value)}
          placeholder={`Search ${activeLabel}`}
          aria-label={`Search ${activeLabel}`}
        />
      </label>

      <label className="filter-select">
        <Filter size={16} />
        <select
          value={filters.priority}
          onChange={(event) => onFilterChange("priority", event.target.value)}
          aria-label="Filter by priority"
        >
          <option value="all">All priorities</option>
          {PRIORITIES.map((priority) => (
            <option key={priority.id} value={priority.id}>
              {priority.label}
            </option>
          ))}
        </select>
      </label>

      <label className="filter-select">
        <CircleUserRound size={16} />
        <select
          value={filters.assignee}
          onChange={(event) => onFilterChange("assignee", event.target.value)}
          aria-label="Filter by assignee"
        >
          <option value="all">All assignees</option>
          {assignees.map((assignee) => (
            <option key={assignee} value={assignee}>
              {assignee}
            </option>
          ))}
        </select>
      </label>

      <button
        className="ghost-button"
        type="button"
        onClick={onResetFilters}
        disabled={!activeFilterCount}
      >
        <X size={16} />
        Clear
        {activeFilterCount > 0 && <span className="count-badge">{activeFilterCount}</span>}
      </button>

      <div className="toolbar-spacer" />

      <button className="ghost-button" type="button" onClick={onUndo} disabled={!undoCount}>
        <RotateCcw size={16} />
        Undo
        {undoCount > 0 && <span className="count-badge">{undoCount}</span>}
      </button>
      <button className="ghost-button icon-only-mobile" type="button" onClick={onRedo} disabled={!redoCount}>
        <RotateCcw className="redo-icon" size={16} />
        Redo
        {redoCount > 0 && <span className="count-badge">{redoCount}</span>}
      </button>
      <button className="primary-button" type="button" onClick={onCreate}>
        <Plus size={17} />
        Task
      </button>
    </div>
  );
}

function SummaryView({ board, visibleTasks, activeFilterCount, onViewChange, onEdit }) {
  const allTasks = Object.values(board.tasks);
  const doneCount = visibleTasks.filter((task) => task.status === "done").length;
  const inProgressCount = visibleTasks.filter((task) => task.status === "inProgress").length;
  const todoCount = visibleTasks.filter((task) => task.status === "todo").length;
  const highCount = visibleTasks.filter((task) => task.priority === "High").length;
  const dueSoonCount = visibleTasks.filter((task) => {
    const remainingDays = daysUntil(task.dueDate);
    return task.status !== "done" && remainingDays !== null && remainingDays >= 0 && remainingDays <= 7;
  }).length;
  const overdueCount = visibleTasks.filter(
    (task) => task.status !== "done" && daysUntil(task.dueDate) !== null && daysUntil(task.dueDate) < 0,
  ).length;
  const updatedCount = visibleTasks.filter((task) => task.updatedAt !== task.createdAt).length;

  const priorityCounts = PRIORITIES.map((priority) => ({
    ...priority,
    count: visibleTasks.filter((task) => task.priority === priority.id).length,
  }));

  const assigneeStats = Object.values(
    visibleTasks.reduce((stats, task) => {
      stats[task.assignee] ??= { assignee: task.assignee, total: 0, done: 0 };
      stats[task.assignee].total += 1;
      if (task.status === "done") stats[task.assignee].done += 1;
      return stats;
    }, {}),
  ).sort((left, right) => right.total - left.total || left.assignee.localeCompare(right.assignee));

  const upcomingTasks = [...visibleTasks]
    .filter((task) => task.dueDate)
    .sort((left, right) => parseDate(left.dueDate) - parseDate(right.dueDate))
    .slice(0, 5);
  const recentTasks = [...visibleTasks]
    .sort((left, right) => new Date(right.updatedAt) - new Date(left.updatedAt))
    .slice(0, 5);
  const totalForChart = Math.max(visibleTasks.length, 1);
  const doneStop = (doneCount / totalForChart) * 100;
  const todoStop = ((doneCount + todoCount) / totalForChart) * 100;
  const donutStyle = {
    background: `conic-gradient(#579dff 0 ${doneStop}%, #94c748 ${doneStop}% ${todoStop}%, #bf63f3 ${todoStop}% 100%)`,
  };

  return (
    <section className="view-region summary-view" aria-label="Project summary">
      <div className="summary-callout">
        <div>
          <strong>Customize your Reports view to suit your space.</strong>
          <p>Track completion, priority, recent activity, and upcoming work from the same board data.</p>
        </div>
        <button className="ghost-button" type="button" onClick={() => onViewChange("board")}>
          View all work items
        </button>
      </div>

      <div className="summary-filter-row">
        <button className="ghost-button" type="button">
          <Filter size={16} />
          Filter
        </button>
        {activeFilterCount > 0 && <span>{activeFilterCount} active filter{activeFilterCount === 1 ? "" : "s"}</span>}
      </div>

      <div className="metric-grid">
        <MetricCard icon={<CheckSquare size={20} />} label="completed" value={doneCount} detail="in the last 7 days" />
        <MetricCard icon={<Pencil size={20} />} label="updated" value={updatedCount || inProgressCount} detail="in the last 7 days" />
        <MetricCard icon={<Plus size={20} />} label="created" value={allTasks.length} detail="in the last 7 days" />
        <MetricCard icon={<CalendarDays size={20} />} label="due soon" value={dueSoonCount + overdueCount} detail="in the next 7 days" />
      </div>

      <div className="summary-layout">
        <section className="summary-panel">
          <header className="panel-heading">
            <div>
              <h2>Status overview</h2>
              <p>Get a snapshot of the status of your work items.</p>
            </div>
            <button className="ghost-button" type="button" onClick={() => onViewChange("board")}>
              View all work items
            </button>
          </header>
          <div className="status-overview">
            <div className="status-donut" style={donutStyle}>
              <div>
                <strong>{visibleTasks.length}</strong>
                <span>Total work items</span>
              </div>
            </div>
            <div className="status-legend">
              <span><i className="legend-done" />Done: {doneCount}</span>
              <span><i className="legend-todo" />To Do: {todoCount}</span>
              <span><i className="legend-progress" />In Progress: {inProgressCount}</span>
            </div>
          </div>
        </section>

        <section className="summary-panel">
          <header className="panel-heading">
            <div>
              <h2>Recent activity</h2>
              <p>Stay up to date with what's happening across the space.</p>
            </div>
            <MoreHorizontal size={20} />
          </header>
          <div className="activity-feed">
            {recentTasks.length ? (
              recentTasks.map((task) => (
                <button className="activity-item" type="button" key={task.id} onClick={() => onEdit(task.id)}>
                  <span className="avatar">{initials(task.assignee)}</span>
                  <span>
                    <strong>{task.assignee}</strong> updated <em>{task.title}</em>
                    <small>{task.id} · {STATUS_BY_ID[task.status].label}</small>
                  </span>
                </button>
              ))
            ) : (
              <EmptyView label="No recent activity" />
            )}
          </div>
        </section>

        <section className="summary-panel">
          <header className="panel-heading">
            <div>
              <h2>Priority breakdown</h2>
              <p>Get a holistic view of how work is being prioritized.</p>
            </div>
            <BarChart3 size={20} />
          </header>
          <div className="priority-stack">
            {priorityCounts.map((priority) => (
              <div className={`priority-row priority-${priority.id.toLowerCase()}`} key={priority.id}>
                <span>{priority.label}</span>
                <strong>{priority.count}</strong>
              </div>
            ))}
          </div>
        </section>

        <section className="summary-panel">
          <header className="panel-heading">
            <div>
              <h2>Types of work</h2>
              <p>{assigneeStats.length} assignee{assigneeStats.length === 1 ? "" : "s"} across visible work.</p>
            </div>
            <UsersRound size={20} />
          </header>
          <div className="upcoming-list">
            {upcomingTasks.length ? (
              upcomingTasks.map((task) => (
                <button className="upcoming-item" type="button" key={task.id} onClick={() => onEdit(task.id)}>
                  <span className="issue-key">
                    <CheckSquare size={15} />
                    {task.id}
                  </span>
                  <strong>{task.title}</strong>
                  <span>{formatDueDate(task.dueDate)}</span>
                </button>
              ))
            ) : (
              <EmptyView label="No dated tasks" />
            )}
          </div>
        </section>
      </div>
    </section>
  );
}

function MetricCard({ icon, label, value, detail }) {
  return (
    <div className="metric-card">
      <span className="metric-icon" aria-hidden="true">{icon}</span>
      <div>
        <strong>{value} {label}</strong>
        <small>{detail}</small>
      </div>
    </div>
  );
}

function ListView({
  tasks,
  selectedTaskIds,
  activeFilterCount,
  onToggleTask,
  onToggleAll,
  onClearSelection,
  onBulkMove,
  onBulkDelete,
  onEdit,
  onDelete,
  onStatusChange,
  onPriorityChange,
}) {
  const selectedCount = selectedTaskIds.size;
  const allVisibleSelected =
    tasks.length > 0 && tasks.every((task) => selectedTaskIds.has(task.id));

  return (
    <section className="view-region list-view" aria-label="Issue list">
      <div className={`bulk-action-bar ${selectedCount ? "is-visible" : ""}`}>
        <strong>{selectedCount} selected</strong>
        <select
          className="mini-select"
          value=""
          onChange={(event) => {
            if (!event.target.value) return;
            onBulkMove(event.target.value);
            event.target.value = "";
          }}
          aria-label="Move selected tasks"
        >
          <option value="">Move to...</option>
          {STATUSES.map((status) => (
            <option key={status.id} value={status.id}>
              {status.label}
            </option>
          ))}
        </select>
        <button className="ghost-button" type="button" onClick={onClearSelection}>
          <X size={16} />
          Clear
        </button>
        <button className="ghost-button danger-action" type="button" onClick={onBulkDelete}>
          <Trash2 size={16} />
          Delete
        </button>
      </div>

      <div className="list-shell">
        <div className="list-header-row">
          <label className="list-check-cell">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              onChange={onToggleAll}
              disabled={!tasks.length}
              aria-label="Select all visible tasks"
            />
          </label>
          <span>Work</span>
          <span>Status</span>
          <span>Assignee</span>
          <span>Reporter</span>
          <span>Priority</span>
          <span>Resolution</span>
          <span>Created</span>
          <span>Actions</span>
        </div>

        {tasks.length ? (
          tasks.map((task) => (
            <article className={`list-row ${selectedTaskIds.has(task.id) ? "is-selected" : ""}`} key={task.id}>
              <label className="list-check-cell">
                <input
                  type="checkbox"
                  checked={selectedTaskIds.has(task.id)}
                  onChange={() => onToggleTask(task.id)}
                  aria-label={`Select ${task.id}`}
                />
              </label>
              <button className="list-task-title" type="button" onClick={() => onEdit(task.id)}>
                <span className="issue-key">
                  <CheckSquare size={15} />
                  {task.id}
                </span>
                <strong>{task.title}</strong>
                {task.description && <small>{task.description}</small>}
              </button>

              <select
                className="mini-select"
                value={task.status}
                onChange={(event) => onStatusChange(task.id, event.target.value)}
                aria-label={`Change ${task.id} status`}
              >
                {STATUSES.map((status) => (
                  <option key={status.id} value={status.id}>
                    {status.label}
                  </option>
                ))}
              </select>

              <span className="assignee-chip" title={task.assignee}>
                <span className="avatar">{initials(task.assignee)}</span>
                {task.assignee}
              </span>
              <span className="assignee-chip" title="Anurag Sati">
                <span className="avatar">AS</span>
                Anurag Sati
              </span>
              <select
                className={`mini-select priority-${task.priority.toLowerCase()}`}
                value={task.priority}
                onChange={(event) => onPriorityChange(task.id, event.target.value)}
                aria-label={`Change ${task.id} priority`}
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority.id} value={priority.id}>
                    {priority.label}
                  </option>
                ))}
              </select>
              <span>{task.status === "done" ? "Done" : "Unresolved"}</span>
              <span>{formatDateTime(task.createdAt)}</span>
              <span className="row-actions">
                <button className="icon-button subtle" type="button" onClick={() => onEdit(task.id)} title="Edit task">
                  <Pencil size={15} />
                </button>
                <button className="icon-button danger" type="button" onClick={() => onDelete(task.id)} title="Delete task">
                  <Trash2 size={15} />
                </button>
              </span>
            </article>
          ))
        ) : (
          <EmptyView label={activeFilterCount ? "No tasks match the filters" : "No tasks yet"} />
        )}
      </div>
    </section>
  );
}

function TimelineView({ tasks, activeFilterCount, onEdit, onStatusChange }) {
  const datedTasks = tasks.filter((task) => task.dueDate);
  const timelineStart = useMemo(() => {
    const dates = datedTasks.map((task) => parseDate(task.dueDate)).filter(Boolean);
    const start = dates.length ? new Date(Math.min(...dates.map((date) => date.getTime()))) : new Date();
    start.setDate(start.getDate() - 2);
    start.setHours(0, 0, 0, 0);
    return start;
  }, [datedTasks]);

  const days = useMemo(
    () =>
      Array.from({ length: 14 }, (_, index) => {
        const day = new Date(timelineStart);
        day.setDate(timelineStart.getDate() + index);
        return day;
      }),
    [timelineStart],
  );

  function getTimelineStyle(task) {
    const dueDate = parseDate(task.dueDate);
    if (!dueDate) return null;

    const start = new Date(dueDate);
    start.setDate(start.getDate() - 2);
    const offset = Math.max(0, Math.round((start - timelineStart) / 86400000));
    const span = Math.min(3, days.length - offset);
    return {
      gridColumn: `${offset + 1} / span ${Math.max(span, 1)}`,
    };
  }

  return (
    <section className="view-region timeline-view" aria-label="Timeline">
      <div className="timeline-shell">
        <div className="timeline-header">
          <span>Work item</span>
          <div className="timeline-days" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(56px, 1fr))` }}>
            {days.map((day) => (
              <span key={day.toISOString()}>
                {new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(day)}
              </span>
            ))}
          </div>
        </div>

        {tasks.length ? (
          tasks.map((task) => {
            const style = getTimelineStyle(task);
            return (
              <article className="timeline-row" key={task.id}>
                <div className="timeline-title-group">
                  <button className="timeline-title" type="button" onClick={() => onEdit(task.id)}>
                    <span className="issue-key">
                      <CheckSquare size={15} />
                      {task.id}
                    </span>
                    <strong>{task.title}</strong>
                    <small>{task.assignee}</small>
                  </button>
                  <select
                    className="mini-select timeline-status"
                    value={task.status}
                    onChange={(event) => onStatusChange(task.id, event.target.value)}
                    aria-label={`Change ${task.id} status`}
                  >
                    {STATUSES.map((status) => (
                      <option key={status.id} value={status.id}>
                        {status.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="timeline-track" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(56px, 1fr))` }}>
                  {days.map((day) => (
                    <span className="timeline-cell" key={day.toISOString()} />
                  ))}
                  {style ? (
                    <button
                      className={`timeline-bar priority-${task.priority.toLowerCase()}`}
                      style={style}
                      type="button"
                      onClick={() => onEdit(task.id)}
                    >
                      {formatDueDate(task.dueDate)}
                    </button>
                  ) : (
                    <button className="timeline-no-date" type="button" onClick={() => onEdit(task.id)}>
                      No date
                    </button>
                  )}
                </div>
              </article>
            );
          })
        ) : (
          <EmptyView label={activeFilterCount ? "No tasks match the filters" : "No tasks yet"} />
        )}
      </div>
    </section>
  );
}

function EmptyView({ label }) {
  return (
    <div className="empty-view">
      <span>{label}</span>
    </div>
  );
}

function BoardView({
  board,
  filteredColumns,
  activeFilterCount,
  draggingId,
  dropHint,
  onCreate,
  onEdit,
  onDelete,
  onMoveStatus,
  onReorder,
  onDragStart,
  onDragEnd,
  onCardDragOver,
  onCardDrop,
  onColumnDragOver,
  onColumnDrop,
}) {
  return (
    <section className="view-region board-region" aria-label="Kanban board">
      <div className="board">
        {STATUSES.map((status) => (
          <BoardColumn
            key={status.id}
            status={status}
            allCount={board.columns[status.id].length}
            visibleTaskIds={filteredColumns[status.id]}
            tasks={board.tasks}
            activeFilterCount={activeFilterCount}
            draggingId={draggingId}
            dropHint={dropHint}
            onCreate={() => onCreate(status.id)}
            onEdit={onEdit}
            onDelete={onDelete}
            onMoveStatus={onMoveStatus}
            onReorder={onReorder}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            onCardDragOver={onCardDragOver}
            onCardDrop={onCardDrop}
            onColumnDragOver={onColumnDragOver}
            onColumnDrop={onColumnDrop}
          />
        ))}
      </div>
    </section>
  );
}

function BoardColumn({
  status,
  allCount,
  visibleTaskIds,
  tasks,
  activeFilterCount,
  draggingId,
  dropHint,
  onCreate,
  onEdit,
  onDelete,
  onMoveStatus,
  onReorder,
  onDragStart,
  onDragEnd,
  onCardDragOver,
  onCardDrop,
  onColumnDragOver,
  onColumnDrop,
}) {
  const isDropEnd = dropHint?.statusId === status.id && dropHint.position === "end";
  const hasHiddenMatches = activeFilterCount > 0 && allCount > visibleTaskIds.length;

  return (
    <section
      className={`board-column ${isDropEnd ? "is-drop-end" : ""}`}
      onDragOver={(event) => onColumnDragOver(event, status.id)}
      onDrop={(event) => onColumnDrop(event, status.id)}
    >
      <header className="column-header">
        <div>
          <h2>
            {status.heading}
            <span>{visibleTaskIds.length}</span>
          </h2>
          {hasHiddenMatches && <p>{allCount - visibleTaskIds.length} hidden by filters</p>}
        </div>
        <button className="icon-button subtle" type="button" onClick={onCreate} title={`Create in ${status.label}`}>
          <Plus size={17} />
        </button>
      </header>

      <div className="task-list">
        {visibleTaskIds.map((taskId, index) => {
          const task = tasks[taskId];
          return (
            <TaskCard
              key={taskId}
              task={task}
              index={index}
              total={visibleTaskIds.length}
              isDragging={draggingId === taskId}
              dropHint={dropHint}
              onEdit={() => onEdit(taskId)}
              onDelete={() => onDelete(taskId)}
              onMoveLeft={() => onMoveStatus(taskId, -1)}
              onMoveRight={() => onMoveStatus(taskId, 1)}
              onMoveUp={() => onReorder(taskId, -1)}
              onMoveDown={() => onReorder(taskId, 1)}
              onDragStart={(event) => onDragStart(event, taskId)}
              onDragEnd={onDragEnd}
              onDragOver={(event) => onCardDragOver(event, status.id, taskId)}
              onDrop={(event) => onCardDrop(event, status.id, taskId)}
            />
          );
        })}

        {visibleTaskIds.length === 0 && (
          <button className="empty-column" type="button" onClick={onCreate}>
            <Plus size={18} />
            <span>{activeFilterCount ? "No visible tasks" : "Create task"}</span>
          </button>
        )}

        {isDropEnd && <div className="drop-end-line" />}
      </div>
    </section>
  );
}

function TaskCard({
  task,
  index,
  total,
  isDragging,
  dropHint,
  onEdit,
  onDelete,
  onMoveLeft,
  onMoveRight,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
}) {
  const showDropBefore =
    dropHint?.overId === task.id && dropHint?.position === "before";
  const showDropAfter =
    dropHint?.overId === task.id && dropHint?.position === "after";

  return (
    <article
      className={`task-card priority-${task.priority.toLowerCase()} ${
        isDragging ? "is-dragging" : ""
      }`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {showDropBefore && <div className="drop-line before" />}
      {showDropAfter && <div className="drop-line after" />}

      <div className="task-card-header">
        <GripVertical className="drag-handle" size={16} aria-hidden="true" />
        <button className="task-title-button" type="button" onClick={onEdit}>
          {task.title}
        </button>
        <span className="priority-pill">{task.priority}</span>
      </div>

      {task.description && <p className="task-description">{task.description}</p>}

      <div className="task-meta">
        <span className="issue-key">
          <CheckSquare size={15} />
          {task.id}
        </span>
        <span>{formatDueDate(task.dueDate)}</span>
      </div>

      <div className="task-footer">
        <span className="assignee-chip" title={task.assignee}>
          <span className="avatar">{initials(task.assignee)}</span>
          {task.assignee}
        </span>
        <div className="card-actions">
          <button className="icon-button subtle" type="button" onClick={onMoveUp} disabled={index === 0} title="Move up">
            <ArrowUp size={15} />
          </button>
          <button className="icon-button subtle" type="button" onClick={onMoveDown} disabled={index === total - 1} title="Move down">
            <ArrowDown size={15} />
          </button>
          <button className="icon-button subtle" type="button" onClick={onMoveLeft} disabled={task.status === STATUSES[0].id} title="Move left">
            <ChevronLeft size={15} />
          </button>
          <button className="icon-button subtle" type="button" onClick={onMoveRight} disabled={task.status === STATUSES[STATUSES.length - 1].id} title="Move right">
            <ChevronRight size={15} />
          </button>
          <button className="icon-button subtle" type="button" onClick={onEdit} title="Edit task">
            <Pencil size={15} />
          </button>
          <button className="icon-button danger" type="button" onClick={onDelete} title="Delete task">
            <Trash2 size={15} />
          </button>
        </div>
      </div>
    </article>
  );
}

function TaskModal({ mode, task, defaultStatus, assignees, onClose, onSubmit }) {
  const [form, setForm] = useState(() => ({
    title: task?.title ?? "",
    description: task?.description ?? "",
    priority: task?.priority ?? "Medium",
    assignee: task?.assignee ?? assignees[0] ?? "Anurag Sati",
    status: task?.status ?? defaultStatus,
    dueDate: task?.dueDate ?? "",
  }));
  const [submitted, setSubmitted] = useState(false);

  const titleError = submitted && !form.title.trim();

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    setSubmitted(true);

    if (!form.title.trim()) return;
    onSubmit(form);
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <form className="task-modal" onSubmit={handleSubmit} onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header">
          <div>
            <h2>{mode === "edit" ? `Edit ${task.id}` : "Create Task"}</h2>
            <p>Required fields are marked with an asterisk <span>*</span></p>
          </div>
          <button className="icon-button subtle" type="button" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-grid">
          <label className={`field full ${titleError ? "has-error" : ""}`}>
            <span>Summary *</span>
            <input
              autoFocus
              value={form.title}
              onChange={(event) => updateField("title", event.target.value)}
              placeholder="Task title"
            />
            {titleError && (
              <small>
                <AlertTriangle size={14} />
                Summary is required
              </small>
            )}
          </label>

          <label className="field">
            <span>Status</span>
            <select
              value={form.status}
              onChange={(event) => updateField("status", event.target.value)}
            >
              {STATUSES.map((status) => (
                <option key={status.id} value={status.id}>
                  {status.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Priority</span>
            <select
              value={form.priority}
              onChange={(event) => updateField("priority", event.target.value)}
            >
              {PRIORITIES.map((priority) => (
                <option key={priority.id} value={priority.id}>
                  {priority.label}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Assignee</span>
            <input
              list="assignee-options"
              value={form.assignee}
              onChange={(event) => updateField("assignee", event.target.value)}
              placeholder="Assignee name"
            />
            <datalist id="assignee-options">
              {assignees.map((assignee) => (
                <option key={assignee} value={assignee} />
              ))}
            </datalist>
          </label>

          <label className="field">
            <span>Due date</span>
            <input
              type="date"
              value={form.dueDate}
              onChange={(event) => updateField("dueDate", event.target.value)}
            />
          </label>

          <label className="field full">
            <span>Description</span>
            <textarea
              value={form.description}
              onChange={(event) => updateField("description", event.target.value)}
              placeholder="Add a description..."
              rows="5"
            />
          </label>
        </div>

        <footer className="modal-footer">
          <button className="ghost-button" type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-button" type="submit">
            {mode === "edit" ? "Save" : "Create"}
          </button>
        </footer>
      </form>
    </div>
  );
}

export { boardReducer, createDefaultBoard, moveTask, STATUSES };

export default App;
