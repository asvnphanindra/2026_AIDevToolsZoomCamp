import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityLog } from "@/components/ActivityLog";
import { BottomSheet } from "@/components/BottomSheet";
import { DayAgenda } from "@/components/DayAgenda";
import { DayGrid } from "@/components/DayGrid";
import { LessonPlanner } from "@/components/LessonPlanner";
import { LiveClock } from "@/components/LiveClock";
import { MonthCalendarView } from "@/components/MonthCalendarView";
import { PlannerAreas } from "@/components/PlannerAreas";
import { Settings } from "@/components/Settings";
import { SetupWizard } from "@/components/SetupWizard";
import { TaskBacklog } from "@/components/TaskBacklog";
import {
  placedBlockFromSchedule,
  TaskEditor,
} from "@/components/TaskEditor";
import { ThreeWeekView } from "@/components/ThreeWeekView";
import { useAuth } from "@/hooks/useAuth";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import { SecondClockProvider } from "@/hooks/useSecondClock";
import { dateKeyInTz } from "@/lib/time";
import {
  SETUP_TEMPLATES,
  type SetupTemplateId,
} from "@/data/templates";
import {
  fictionalSeed,
  type SeedArea,
  type SeedBand,
  type SeedRoutine,
  type SeedSchedule,
} from "@/data/fictional-seed";
import {
  appendActivity,
  loadActivityLog,
  type ActivityActor,
  type ActivityEntry,
} from "@/lib/activity-log";
import { migrateJobAreaName } from "@/lib/areas";
import { type PlacedBlock } from "@/lib/blocks";
import {
  mergeCalendarEvents,
  type CalendarEvent,
} from "@/lib/calendar-events";
import {
  expandAllSeries,
  type CalendarSeries,
} from "@/lib/calendar-series";
import type { BlockCheckIn } from "@/lib/checkin";
import {
  DEFAULT_USER_SETTINGS,
  loadPersonalConfig,
  loadUserConfig,
  saveUserSettings,
  type ConfigDayType,
  type UserSettings,
} from "@/lib/config";
import {
  loadDemoPlannerState,
  replaceDemoCheckIns,
  replaceDemoCollection,
} from "@/lib/demo-store";
import { type FocusItem } from "@/lib/focus";
import { type AreaGoal } from "@/lib/area-goals";
import { isoWeekPeriod } from "@/lib/goals";
import { migrateLocalToUsers } from "@/lib/migrate-local";
import {
  demoRoot,
  loadPlannerState,
  replaceCheckIns,
  replaceCollection,
  usersRoot,
} from "@/lib/planner-store";
import { type DailyRule } from "@/lib/rules";
import {
  loadPhoneDayView,
  writePhoneDayView,
  type PhoneDayView,
} from "@/lib/phone-day-view";
import {
  loadSchedulerLayerMode,
  showsTasksToFocus,
  writeSchedulerLayerMode,
  type SchedulerLayerMode,
} from "@/lib/scheduler-layers";
import { seedDemoWithTemplate } from "@/lib/seed";
import {
  backlogTaskFromAreaGoal,
  openBacklogForGoalWeek,
  type BacklogTask,
} from "@/lib/tasks";
import { scheduleFromTeachingPlan } from "@/lib/schedules";
import {
  JOB_AREA_ID,
  loadOrSeedTeachingPlan,
  persistTeachingPlan,
  type TeachingPlanState,
} from "@/lib/teaching-plan";
import {
  loadOrSeedTlpPlan,
  persistTlpPlan,
  type TlpPlan,
} from "@/lib/tlp";
import { type WeekHorizonItem } from "@/lib/week-horizon";
import {
  actorRoleFromProfile,
  ensureWorkspaceOwner,
  type WorkspaceProfile,
} from "@/lib/workspace";

type AppView =
  | "scheduler"
  | "planner"
  | "weeks"
  | "calendar"
  | "activity"
  | "tlp"
  | "more"
  | "settings";

function appViewFromPath(pathname: string): AppView | null {
  if (pathname === "/tlp" || pathname.startsWith("/tlp/")) return "tlp";
  return null;
}

function syncPathForView(view: AppView) {
  if (typeof window === "undefined") return;
  const path = window.location.pathname;
  if (view === "tlp") {
    if (path !== "/tlp") window.history.pushState({}, "", "/tlp");
    return;
  }
  if (path === "/tlp" || path.startsWith("/tlp/")) {
    window.history.pushState({}, "", "/");
  }
}

function emptyDemoBootstrap() {
  return {
    tasks: [] as BacklogTask[],
    blocks: [] as PlacedBlock[],
    areas: [] as SeedArea[],
    rules: [] as DailyRule[],
    focusItems: [] as FocusItem[],
    weekHorizon: [] as WeekHorizonItem[],
    oneOffEvents: [] as CalendarEvent[],
    calendarSeries: [] as CalendarSeries[],
    areaGoals: [] as AreaGoal[],
    checkIns: {} as Record<string, BlockCheckIn>,
  };
}

/** Auth shell + scheduler / planner / 3-week / calendar. */
export function AuthShell() {
  const {
    user,
    view,
    ready,
    error,
    busy,
    isDemo,
    signInWithEmail,
    createAccountWithEmail,
    signInDemo,
    signOut,
  } = useAuth();

  const [appView, setAppView] = useState<AppView>(() =>
    typeof window !== "undefined"
      ? appViewFromPath(window.location.pathname) ?? "scheduler"
      : "scheduler",
  );
  const goAppView = useCallback((next: AppView) => {
    setAppView(next);
    syncPathForView(next);
  }, []);
  useEffect(() => {
    const onPop = () => {
      setAppView(appViewFromPath(window.location.pathname) ?? "scheduler");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [fabOpen, setFabOpen] = useState(false);
  const [anchorDate, setAnchorDate] = useState<string | undefined>(undefined);
  const [fabScheduleDate, setFabScheduleDate] = useState<string | undefined>(
    undefined,
  );
  const [phoneDayView, setPhoneDayView] = useState<PhoneDayView>(() =>
    loadPhoneDayView(),
  );
  const breakpoint = useBreakpoint();
  const isPhone = breakpoint === "phone";
  const [dataReady, setDataReady] = useState(false);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const plannerUidRef = useRef<string | null>(null);

  const [tasks, setTasks] = useState<BacklogTask[]>([]);
  const [blocks, setBlocks] = useState<PlacedBlock[]>([]);
  const [areas, setAreas] = useState<SeedArea[]>([]);
  const [rules, setRules] = useState<DailyRule[]>([]);
  const [focusItems, setFocusItems] = useState<FocusItem[]>([]);
  const [weekHorizon, setWeekHorizon] = useState<WeekHorizonItem[]>([]);
  const [oneOffEvents, setOneOffEvents] = useState<CalendarEvent[]>([]);
  const [calendarSeries, setCalendarSeries] = useState<CalendarSeries[]>([]);
  const [areaGoals, setAreaGoals] = useState<AreaGoal[]>([]);
  const [checkIns, setCheckIns] = useState<Record<string, BlockCheckIn>>({});
  const [bands, setBands] = useState<SeedBand[]>([]);
  const [routines, setRoutines] = useState<SeedRoutine[]>([]);
  const [schedules, setSchedules] = useState<SeedSchedule[]>([]);
  const [dayTypes, setDayTypes] = useState<ConfigDayType[]>([]);
  const [userSettings, setUserSettings] = useState<UserSettings>({
    ...DEFAULT_USER_SETTINGS,
  });
  const [layerMode, setLayerMode] = useState<SchedulerLayerMode>("combined");
  const [tlpPlan, setTlpPlan] = useState<TlpPlan | null>(null);
  const [teachingPlan, setTeachingPlan] = useState<TeachingPlanState | null>(
    null,
  );
  const [activityEntries, setActivityEntries] = useState<ActivityEntry[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceProfile | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [demoNeedsTemplate, setDemoNeedsTemplate] = useState(false);

  const workspaceOwnerUid = workspace?.workspaceOwnerUid || user?.uid || "";

  const activityActor = useMemo((): ActivityActor | null => {
    if (!user) return null;
    if (isDemo) {
      return {
        uid: user.uid,
        label: view?.displayName || "Demo",
        role: "human",
      };
    }
    if (workspace) {
      return {
        uid: user.uid,
        label:
          workspace.displayName ||
          user.displayName ||
          user.email ||
          user.uid,
        role: actorRoleFromProfile(workspace),
      };
    }
    return {
      uid: user.uid,
      label: user.displayName || user.email || user.uid,
      role: "owner",
    };
  }, [user, isDemo, view?.displayName, workspace]);

  const logActivity = useCallback(
    async (input: {
      action: string;
      entityType: string;
      entityId: string;
      summary: string;
    }) => {
      if (!activityActor || !workspaceOwnerUid) return;
      try {
        const entry = await appendActivity({
          ownerUid: workspaceOwnerUid,
          isDemo,
          actor: activityActor,
          ...input,
        });
        setActivityEntries((prev) => [entry, ...prev].slice(0, 100));
      } catch {
        // Non-blocking for planner UX.
      }
    },
    [activityActor, workspaceOwnerUid, isDemo],
  );

  // Personal: users/{uid}/… via planner-store (+ one-time localStorage migrate).
  useEffect(() => {
    if (!ready || !user || isDemo) return;
    let cancelled = false;
    plannerUidRef.current = user.uid;
    setDataReady(false);
    setDataLoadError(null);
    setNeedsSetup(false);
    const boot = emptyDemoBootstrap();
    setTasks(boot.tasks);
    setBlocks(boot.blocks);
    setAreas(boot.areas);
    setRules(boot.rules);
    setFocusItems(boot.focusItems);
    setWeekHorizon(boot.weekHorizon);
    setOneOffEvents(boot.oneOffEvents);
    setCalendarSeries(boot.calendarSeries);
    setAreaGoals(boot.areaGoals);
    setCheckIns(boot.checkIns);
    setBands([]);
    setRoutines([]);
    setSchedules([]);
    setDayTypes([]);
    setLayerMode(loadSchedulerLayerMode());
    setPhoneDayView(loadPhoneDayView());

    void (async () => {
      try {
        const profile = await ensureWorkspaceOwner(
          user.uid,
          user.displayName || user.email || "Planner Owner",
        );
        if (cancelled || plannerUidRef.current !== user.uid) return;
        setWorkspace(profile);
        const ownerUid = profile.workspaceOwnerUid || user.uid;
        await migrateLocalToUsers(ownerUid);
        if (cancelled || plannerUidRef.current !== user.uid) return;

        const root = usersRoot(ownerUid);
        const [state, personal, plan, activity, tlp] = await Promise.all([
          loadPlannerState(root),
          loadPersonalConfig(ownerUid),
          loadOrSeedTeachingPlan({
            ownerUid,
            isDemo: false,
            areaId: JOB_AREA_ID,
          }),
          loadActivityLog({ ownerUid, isDemo: false }),
          loadOrSeedTlpPlan({ ownerUid, isDemo: false }),
        ]);
        if (cancelled || plannerUidRef.current !== user.uid) return;

        const areasMigrated = migrateJobAreaName(state.areas);
        setAreas(areasMigrated);
        if (areasMigrated !== state.areas) {
          void replaceCollection(root, "areas", areasMigrated);
        }
        setTasks(state.tasks);
        setBlocks(state.blocks);
        setRules(state.rules);
        setFocusItems(state.focusItems);
        setWeekHorizon(state.weekHorizon);
        setOneOffEvents(state.events.filter((e) => !e.seriesId));
        setCalendarSeries(state.series);
        setAreaGoals(state.areaGoals);
        setCheckIns(state.checkIns);
        setBands(personal.bands);
        setRoutines(personal.routines);
        setSchedules(personal.schedules);
        setDayTypes(personal.dayTypes);
        setUserSettings(personal.settings);
        setTeachingPlan(plan);
        setTlpPlan(tlp);
        setActivityEntries(activity);
        const emptyConfig =
          areasMigrated.length === 0 &&
          personal.schedules.length === 0 &&
          personal.bands.length === 0;
        setNeedsSetup(
          personal.settings.setupDone !== true && emptyConfig,
        );
        setDataReady(true);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : "Failed to load personal plan from Firestore";
        setDataLoadError(message);
        setDataReady(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, user, isDemo]);

  // Demo: load everything from demo/{uid}/… (no localStorage).
  useEffect(() => {
    if (!ready || !user || !isDemo) return;
    let cancelled = false;
    plannerUidRef.current = user.uid;
    setDataReady(false);
    setDataLoadError(null);
    setNeedsSetup(false);
    setDemoNeedsTemplate(false);
    const boot = emptyDemoBootstrap();
    setTasks(boot.tasks);
    setBlocks(boot.blocks);
    setAreas(boot.areas);
    setRules(boot.rules);
    setFocusItems(boot.focusItems);
    setWeekHorizon(boot.weekHorizon);
    setOneOffEvents(boot.oneOffEvents);
    setCalendarSeries(boot.calendarSeries);
    setAreaGoals(boot.areaGoals);
    setCheckIns(boot.checkIns);
    setBands(fictionalSeed.bands);
    setRoutines(fictionalSeed.routines);
    setSchedules(fictionalSeed.schedule);
    setDayTypes([]);

    void (async () => {
      try {
        const state = await loadDemoPlannerState(user.uid);
        if (cancelled || plannerUidRef.current !== user.uid) return;
        if (state.areas.length === 0) {
          setDemoNeedsTemplate(true);
          setDataReady(true);
          return;
        }
        const areasMigrated = migrateJobAreaName(state.areas);
        setAreas(areasMigrated);
        if (areasMigrated !== state.areas) {
          void replaceDemoCollection(user.uid, "areas", areasMigrated);
        }
        setTasks(state.tasks);
        setBlocks(state.blocks);
        setRules(state.rules);
        setFocusItems(state.focusItems);
        setWeekHorizon(state.weekHorizon);
        setOneOffEvents(state.events.filter((e) => !e.seriesId));
        setCalendarSeries(state.series);
        setAreaGoals(state.areaGoals);
        setCheckIns(state.checkIns);
        const config = await loadUserConfig(demoRoot(user.uid));
        if (cancelled || plannerUidRef.current !== user.uid) return;
        setBands(config.bands.length ? config.bands : fictionalSeed.bands);
        setRoutines(
          config.routines.length ? config.routines : fictionalSeed.routines,
        );
        setSchedules(
          config.schedules.length ? config.schedules : fictionalSeed.schedule,
        );
        setDayTypes(config.dayTypes);
        setUserSettings({
          ...DEFAULT_USER_SETTINGS,
          setupDone: true,
          templateId: "teacher-phd",
        });
        setWorkspace({
          uid: user.uid,
          displayName: fictionalSeed.profile.displayName,
          role: "human",
          workspaceOwnerUid: user.uid,
        });
        try {
          const [plan, activity, tlp] = await Promise.all([
            loadOrSeedTeachingPlan({
              ownerUid: user.uid,
              isDemo: true,
              areaId: JOB_AREA_ID,
            }),
            loadActivityLog({ ownerUid: user.uid, isDemo: true }),
            loadOrSeedTlpPlan({ ownerUid: user.uid, isDemo: true }),
          ]);
          if (cancelled || plannerUidRef.current !== user.uid) return;
          setTeachingPlan(plan);
          setTlpPlan(tlp);
          setActivityEntries(activity);
        } catch {
          if (cancelled) return;
          setTeachingPlan(
            await loadOrSeedTeachingPlan({
              ownerUid: user.uid,
              isDemo: true,
              areaId: JOB_AREA_ID,
            }),
          );
        }
        setDemoNeedsTemplate(false);
        setDataReady(true);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load demo from Firestore";
        setDataLoadError(message);
        setDataReady(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, user, isDemo]);

  const persistPlanner = useCallback(
    async (name: string, rows: Array<Record<string, unknown> & { id: string }>) => {
      const uid = plannerUidRef.current;
      if (!uid) return;
      if (isDemo) {
        await replaceDemoCollection(uid, name, rows);
        return;
      }
      await replaceCollection(usersRoot(uid), name, rows);
    },
    [isDemo],
  );

  const onTasksChange = useCallback(
    (next: BacklogTask[]) => {
      setTasks(next);
      void persistPlanner("tasks", next);
      void logActivity({
        action: "update",
        entityType: "tasks",
        entityId: "backlog",
        summary: `Updated backlog (${next.length} tasks)`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onBlocksChange = useCallback(
    (next: PlacedBlock[]) => {
      setBlocks(next);
      void persistPlanner("blocks", next);
      void logActivity({
        action: "update",
        entityType: "blocks",
        entityId: "placed",
        summary: `Updated placed blocks (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onAreasChange = useCallback(
    (next: SeedArea[]) => {
      setAreas(next);
      void persistPlanner("areas", next);
      void logActivity({
        action: "update",
        entityType: "areas",
        entityId: "list",
        summary: `Updated areas (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onRulesChange = useCallback(
    (next: DailyRule[]) => {
      setRules(next);
      void persistPlanner("rules", next);
      void logActivity({
        action: "update",
        entityType: "rules",
        entityId: "daily",
        summary: `Updated daily minimums (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onFocusItemsChange = useCallback(
    (next: FocusItem[]) => {
      setFocusItems(next);
      void persistPlanner("focusItems", next);
      void logActivity({
        action: "update",
        entityType: "focusItems",
        entityId: "list",
        summary: `Updated standing focus (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onWeekHorizonChange = useCallback(
    (next: WeekHorizonItem[]) => {
      setWeekHorizon(next);
      void persistPlanner(
        "weekHorizon",
        next as Array<Record<string, unknown> & { id: string }>,
      );
      void logActivity({
        action: "update",
        entityType: "weekHorizon",
        entityId: "list",
        summary: `Updated week horizon (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onAreaGoalsChange = useCallback(
    (next: AreaGoal[]) => {
      setAreaGoals(next);
      void persistPlanner("areaGoals", next);
      void logActivity({
        action: "update",
        entityType: "areaGoals",
        entityId: "list",
        summary: `Updated area goals (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onTeachingPlanChange = useCallback(
    (next: TeachingPlanState) => {
      setTeachingPlan(next);
      if (!workspaceOwnerUid) return;
      void (async () => {
        await persistTeachingPlan({
          ownerUid: workspaceOwnerUid,
          isDemo,
          state: next,
        });
        await logActivity({
          action: "update",
          entityType: "teachingPlan",
          entityId: next.id,
          summary: `Updated teaching plan (${next.topics.length} topics)`,
        });
      })();
    },
    [workspaceOwnerUid, isDemo, logActivity],
  );

  const onTlpPlanChange = useCallback(
    (next: TlpPlan) => {
      setTlpPlan(next);
      if (!workspaceOwnerUid) return;
      void persistTlpPlan({
        ownerUid: workspaceOwnerUid,
        isDemo,
        state: next,
      });
    },
    [workspaceOwnerUid, isDemo],
  );

  const onLayerModeChange = useCallback(
    (mode: SchedulerLayerMode) => {
      setLayerMode(mode);
      // UI chrome only — never localStorage in demo.
      if (!isDemo && typeof localStorage !== "undefined") {
        writeSchedulerLayerMode(mode);
      }
    },
    [isDemo],
  );

  const onPhoneDayViewChange = useCallback(
    (next: PhoneDayView) => {
      setPhoneDayView(next);
      if (!isDemo && typeof localStorage !== "undefined") {
        writePhoneDayView(next);
      }
    },
    [isDemo],
  );

  const onCalendarSeriesChange = useCallback(
    (next: CalendarSeries[]) => {
      setCalendarSeries(next);
      void persistPlanner(
        "series",
        next as Array<Record<string, unknown> & { id: string }>,
      );
      void logActivity({
        action: "update",
        entityType: "series",
        entityId: "calendar",
        summary: `Updated calendar series (${next.length})`,
      });
    },
    [persistPlanner, logActivity],
  );

  const onCheckInsChange = useCallback(
    (next: Record<string, BlockCheckIn>) => {
      setCheckIns(next);
      const uid = plannerUidRef.current;
      if (!uid) return;
      if (isDemo) {
        void replaceDemoCheckIns(uid, next);
      } else {
        void replaceCheckIns(usersRoot(uid), next);
      }
    },
    [isDemo],
  );

  const plannerTz = "Asia/Kolkata";
  const thisWeekPeriod = useMemo(
    () => isoWeekPeriod(new Date(), plannerTz),
    [],
  );

  const calendarEvents = useMemo(
    () =>
      mergeCalendarEvents(
        oneOffEvents,
        expandAllSeries(calendarSeries, new Date(), plannerTz),
      ),
    [calendarSeries, oneOffEvents],
  );

  const weekBacklogGoalIds = useMemo(() => {
    const ids = new Set<string>();
    for (const t of tasks) {
      if (
        t.status === "backlog" &&
        t.goalId &&
        t.period === thisWeekPeriod
      ) {
        ids.add(t.goalId);
      }
    }
    return ids;
  }, [tasks, thisWeekPeriod]);

  const onAddGoalToWeekBacklog = useCallback(
    (goal: AreaGoal) => {
      const base = tasks;
      const existing = openBacklogForGoalWeek(
        base,
        goal.id,
        thisWeekPeriod,
      );
      if (existing) return;
      const card = backlogTaskFromAreaGoal(goal, {
        timezone: plannerTz,
      });
      const id = base.some((t) => t.id === card.id)
        ? `task-goal-${Date.now().toString(36)}`
        : card.id;
      onTasksChange([{ ...card, id }, ...base]);
    },
    [tasks, onTasksChange, thisWeekPeriod],
  );

  const openSchedulerFocus = useCallback(() => {
    onLayerModeChange("focus");
    setAppView("scheduler");
  }, [onLayerModeChange]);

  // Must stay above early returns — conditional hooks blank the post-login tree.
  const versionedSchedules = useMemo(
    () => (teachingPlan ? [scheduleFromTeachingPlan(teachingPlan)] : []),
    [teachingPlan],
  );

  if (!ready) {
    return (
      <main className="shell">
        <p className="muted">Loading auth…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="shell">
        <header className="brand">
          <h1>Samaya Scheduler</h1>
          <p className="lede">
            Sign in with email to keep your plan private, or try the fictional
            demo.
          </p>
        </header>
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            void signInWithEmail(email, password);
          }}
        >
          <label className="auth-field">
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              disabled={busy}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="auth-field">
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              disabled={busy}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={6}
            />
          </label>
          <div className="actions">
            <button type="submit" disabled={busy}>
              Sign in
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => void createAccountWithEmail(email, password)}
            >
              Create account
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={signInDemo}
            >
              Try demo
            </button>
          </div>
        </form>
        {error ? <p className="error">{error}</p> : null}
      </main>
    );
  }

  if (!dataReady) {
    return (
      <main className="shell">
        <p className="muted">
          {dataLoadError
            ? `${isDemo ? "Demo" : "Personal"} Firestore error: ${dataLoadError}`
            : isDemo
              ? "Loading demo from Firestore…"
              : "Loading your plan from Firestore…"}
        </p>
        {dataLoadError ? (
          <button type="button" className="secondary" onClick={signOut}>
            Sign out
          </button>
        ) : null}
      </main>
    );
  }

  async function onPickDemoTemplate(id: SetupTemplateId) {
    if (!user) return;
    setDataReady(false);
    try {
      await seedDemoWithTemplate(user.uid, id);
      const state = await loadDemoPlannerState(user.uid);
      const config = await loadUserConfig(demoRoot(user.uid));
      setAreas(migrateJobAreaName(state.areas));
      setTasks(state.tasks);
      setBlocks(state.blocks);
      setRules(state.rules);
      setFocusItems(state.focusItems);
      setWeekHorizon(state.weekHorizon);
      setOneOffEvents(state.events.filter((e) => !e.seriesId));
      setCalendarSeries(state.series);
      setAreaGoals(state.areaGoals);
      setCheckIns(state.checkIns);
      setBands(config.bands.length ? config.bands : fictionalSeed.bands);
      setRoutines(
        config.routines.length ? config.routines : fictionalSeed.routines,
      );
      setSchedules(
        config.schedules.length ? config.schedules : fictionalSeed.schedule,
      );
      setDayTypes(config.dayTypes);
      setUserSettings({
        ...DEFAULT_USER_SETTINGS,
        setupDone: true,
        templateId: id,
      });
      setDemoNeedsTemplate(false);
      setNeedsSetup(false);
      setDataReady(true);
    } catch (err) {
      setDataLoadError(
        err instanceof Error ? err.message : "Failed to apply demo template",
      );
      setDataReady(true);
    }
  }

  if (isDemo && demoNeedsTemplate) {
    return (
      <main className="shell shell-wide">
        <header className="brand">
          <h1>Samaya Scheduler</h1>
          <p className="lede">Choose a fictional demo template</p>
        </header>
        <ul className="template-picker">
          {SETUP_TEMPLATES.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className="template-card tap-target"
                disabled={busy}
                onClick={() => void onPickDemoTemplate(t.id)}
              >
                <strong>{t.name}</strong>
                <span className="muted">{t.description}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="secondary tap-target" onClick={signOut}>
          Sign out
        </button>
      </main>
    );
  }

  if (!isDemo && needsSetup && user) {
    return (
      <main className="shell shell-wide">
        <header className="brand brand-row">
          <div>
            <h1>Samaya Scheduler</h1>
            <p className="lede">Quick setup for your plan</p>
          </div>
          <button type="button" className="secondary tap-target" onClick={signOut}>
            Sign out
          </button>
        </header>
        <SetupWizard
          root={usersRoot(user.uid)}
          onSkipAll={() => {
            void saveUserSettings(user.uid, {
              ...userSettings,
              setupDone: true,
            }).then(() => {
              setUserSettings((s) => ({ ...s, setupDone: true }));
              setNeedsSetup(false);
            });
          }}
          onComplete={(result) => {
            setAreas(result.areas);
            setBands(result.bands);
            setRoutines(result.routines);
            setSchedules(result.schedules);
            setRules(result.rules);
            setCalendarSeries(result.series);
            setUserSettings(result.settings);
            setNeedsSetup(false);
            setAppView("scheduler");
          }}
        />
      </main>
    );
  }

  const showFocusSide = showsTasksToFocus(layerMode) && !isPhone;
  const tz = userSettings.timezone || "Asia/Kolkata";
  const plannerRoot = user
    ? isDemo
      ? demoRoot(user.uid)
      : usersRoot(workspaceOwnerUid || user.uid)
    : usersRoot("");

  const navButtons: { id: AppView; label: string }[] = [
    { id: "scheduler", label: isPhone ? "Today" : "Scheduler" },
    { id: "planner", label: "Planner" },
    { id: "calendar", label: "Calendar" },
    { id: "activity", label: "Activity" },
    { id: "tlp", label: "TLP" },
    ...(!isPhone
      ? [{ id: "settings" as AppView, label: "Settings" }]
      : []),
  ];

  return (
    <SecondClockProvider>
      <main
        className={`shell shell-wide${isPhone ? " shell-phone" : ""}`}
      >
        <header className="brand brand-row">
          <div>
            <h1>Samaya Scheduler</h1>
            <p className="lede">
              {isDemo ? "Demo mode · " : ""}
              {view?.displayName || user.email || user.uid}
              {isDemo
                ? " · Firestore demo/{uid}"
                : " · Firestore users/{uid}"}
            </p>
          </div>
          <div className="header-actions">
            {!isPhone ? (
              <nav className="app-nav" aria-label="App views">
                {navButtons.map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    className={
                      (btn.id === "planner"
                        ? appView === "planner" || appView === "weeks"
                        : appView === btn.id)
                        ? "nav-active"
                        : "secondary"
                    }
                    onClick={() => goAppView(btn.id)}
                  >
                    {btn.label}
                  </button>
                ))}
              </nav>
            ) : null}
            <div className="header-session">
              {!isPhone ? (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={signOut}
                >
                  Sign out
                </button>
              ) : null}
              <LiveClock timeZone={tz} />
            </div>
          </div>
        </header>

        {appView === "planner" ? (
          <PlannerAreas
            areas={areas}
            onAreasChange={onAreasChange}
            rules={rules}
            onRulesChange={onRulesChange}
            areaGoals={areaGoals}
            onAreaGoalsChange={onAreaGoalsChange}
            onOpenWeekOverview={() => setAppView("weeks")}
            onAddGoalToWeekBacklog={onAddGoalToWeekBacklog}
            weekBacklogGoalIds={weekBacklogGoalIds}
            weekPeriod={thisWeekPeriod}
            tasks={tasks}
            onTasksChange={onTasksChange}
            focusItems={focusItems}
            onFocusItemsChange={onFocusItemsChange}
            onOpenSchedulerFocus={openSchedulerFocus}
            teachingPlan={teachingPlan}
            onTeachingPlanChange={onTeachingPlanChange}
          />
        ) : appView === "weeks" ? (
          <ThreeWeekView
            areas={areas}
            items={weekHorizon}
            onItemsChange={onWeekHorizonChange}
            areaGoals={areaGoals}
            onBackToPlanner={() => setAppView("planner")}
          />
        ) : appView === "calendar" ? (
          <MonthCalendarView
            events={calendarEvents}
            series={calendarSeries}
            onSeriesChange={onCalendarSeriesChange}
            timezone={tz}
            isDemo={isDemo}
            onOpenDay={(dateKey) => {
              setAnchorDate(dateKey);
              setAppView("scheduler");
            }}
            onOpenWeek={(dateKey) => {
              setAnchorDate(dateKey);
              setAppView("scheduler");
            }}
            onAddItem={(dateKey) => {
              setAnchorDate(dateKey);
              setFabScheduleDate(dateKey);
              setAppView("scheduler");
              setFabOpen(true);
            }}
          />
        ) : appView === "activity" ? (
          <ActivityLog entries={activityEntries} />
        ) : appView === "tlp" ? (
          tlpPlan ? (
            <LessonPlanner plan={tlpPlan} onPlanChange={onTlpPlanChange} />
          ) : (
            <p className="muted" role="status">
              Loading Teaching Lesson Planner…
            </p>
          )
        ) : appView === "settings" ? (
          user ? (
            <Settings
              root={plannerRoot}
              settings={userSettings}
              onSettingsChange={setUserSettings}
              areas={areas}
              onAreasChange={onAreasChange}
              bands={bands}
              onBandsChange={(next) => {
                setBands(next);
              }}
              routines={routines}
              onRoutinesChange={setRoutines}
              schedules={schedules}
              onSchedulesChange={setSchedules}
              rules={rules}
              onRulesChange={onRulesChange}
              series={calendarSeries}
              onSeriesChange={onCalendarSeriesChange}
              onRerunSetup={
                isDemo
                  ? undefined
                  : () => {
                      setNeedsSetup(true);
                      setUserSettings((s) => ({ ...s, setupDone: false }));
                      void saveUserSettings(workspaceOwnerUid || user.uid, {
                        ...userSettings,
                        setupDone: false,
                      });
                    }
              }
            />
          ) : null
        ) : appView === "more" ? (
          <section className="more-panel" aria-label="More">
            <h2>More</h2>
            <div className="sheet-actions">
              <button
                type="button"
                className="tap-target"
                onClick={() => setAppView("settings")}
              >
                Settings
              </button>
              <button
                type="button"
                className="tap-target"
                onClick={() => setAppView("weeks")}
              >
                Week overview
              </button>
              <button
                type="button"
                className="secondary tap-target"
                disabled={busy}
                onClick={signOut}
              >
                Sign out
              </button>
            </div>
          </section>
        ) : (
          <div
            className={
              showFocusSide
                ? "scheduler-layout"
                : "scheduler-layout scheduler-layout-combined"
            }
          >
            <div className="scheduler-main">
              {areas.length === 0 && bands.length === 0 ? (
                <p className="muted" role="status">
                  Empty plan — open More → Settings or run setup to add areas and
                  bands. Demo classes are not shown on personal accounts.
                </p>
              ) : null}
              {isPhone ? (
                <div className="phone-day-surface">
                  <div
                    className="phone-day-view-toggle"
                    role="group"
                    aria-label="Day view"
                  >
                    <button
                      type="button"
                      className={`tap-target${phoneDayView === "agenda" ? " is-active" : " secondary"}`}
                      aria-pressed={phoneDayView === "agenda"}
                      onClick={() => onPhoneDayViewChange("agenda")}
                    >
                      Agenda
                    </button>
                    <button
                      type="button"
                      className={`tap-target${phoneDayView === "grid" ? " is-active" : " secondary"}`}
                      aria-pressed={phoneDayView === "grid"}
                      onClick={() => onPhoneDayViewChange("grid")}
                    >
                      Grid
                    </button>
                  </div>
                  {phoneDayView === "agenda" ? (
                    <DayAgenda
                      isDemo={isDemo}
                      areas={areas}
                      timezone={tz}
                      anchorDate={anchorDate}
                      tasks={tasks}
                      onTasksChange={onTasksChange}
                      placedBlocks={blocks}
                      onPlacedBlocksChange={onBlocksChange}
                      bands={bands}
                      routines={routines}
                      schedules={schedules}
                      versionedSchedules={versionedSchedules}
                      dayTypes={
                        isDemo ? fictionalSeed.dayTypes : dayTypes
                      }
                      rules={rules}
                      checkIns={checkIns}
                      onCheckInsChange={onCheckInsChange}
                    />
                  ) : (
                    <DayGrid
                      isDemo={isDemo}
                      areas={areas}
                      timezone={tz}
                      anchorDate={anchorDate}
                      daysVisible={1}
                      compact
                      tasks={tasks}
                      onTasksChange={onTasksChange}
                      placedBlocks={blocks}
                      onPlacedBlocksChange={onBlocksChange}
                      layerMode={layerMode}
                      onLayerModeChange={onLayerModeChange}
                      bands={bands}
                      routines={routines}
                      schedules={schedules}
                      versionedSchedules={versionedSchedules}
                      dayTypes={
                        isDemo ? fictionalSeed.dayTypes : dayTypes
                      }
                      rules={rules}
                      checkIns={checkIns}
                      onCheckInsChange={onCheckInsChange}
                    />
                  )}
                </div>
              ) : (
                <DayGrid
                  isDemo={isDemo}
                  areas={areas}
                  timezone={tz}
                  anchorDate={anchorDate}
                  tasks={tasks}
                  onTasksChange={onTasksChange}
                  placedBlocks={blocks}
                  onPlacedBlocksChange={onBlocksChange}
                  layerMode={layerMode}
                  onLayerModeChange={onLayerModeChange}
                  bands={bands}
                  routines={routines}
                  schedules={schedules}
                  versionedSchedules={versionedSchedules}
                  dayTypes={
                    isDemo ? fictionalSeed.dayTypes : dayTypes
                  }
                  rules={rules}
                  checkIns={checkIns}
                  onCheckInsChange={onCheckInsChange}
                />
              )}
            </div>
            {showFocusSide ? (
              <aside className="scheduler-side">
                <TaskBacklog
                  isDemo={isDemo}
                  areas={areas}
                  tasks={tasks}
                  onTasksChange={onTasksChange}
                  placedBlocks={blocks}
                  onPlacedBlocksChange={onBlocksChange}
                />
              </aside>
            ) : null}
          </div>
        )}

        {isPhone ? (
          <>
            <button
              type="button"
              className="fab-add tap-target"
              aria-label="Add task"
              onClick={() => {
                setFabScheduleDate(undefined);
                setFabOpen(true);
              }}
            >
              +
            </button>
            <nav className="tab-bar" aria-label="App tabs">
              {[
                ...navButtons,
                { id: "more" as AppView, label: "More" },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  className={
                    (btn.id === "planner"
                      ? appView === "planner" || appView === "weeks"
                      : appView === btn.id) ||
                    (btn.id === "more" &&
                      (appView === "weeks" || appView === "settings"))
                      ? "nav-active"
                      : "secondary"
                  }
                  onClick={() => goAppView(btn.id)}
                >
                  {btn.label}
                </button>
              ))}
            </nav>
          </>
        ) : null}

        <BottomSheet
          open={fabOpen}
          title="Add task"
          onClose={() => {
            setFabOpen(false);
            setFabScheduleDate(undefined);
          }}
        >
          <TaskEditor
            key={fabScheduleDate || "today"}
            areas={areas}
            showSchedule
            defaultScheduleDate={
              fabScheduleDate || dateKeyInTz(new Date(), tz)
            }
            submitLabel="Add"
            onCancel={() => {
              setFabOpen(false);
              setFabScheduleDate(undefined);
            }}
            onSave={({ task, schedule }) => {
              let nextTasks = [
                { ...task, id: task.id || `task-${Date.now()}` },
                ...tasks,
              ];
              if (schedule) {
                const block = placedBlockFromSchedule(
                  nextTasks[0]!,
                  schedule,
                  areas,
                );
                nextTasks = nextTasks.map((t, i) =>
                  i === 0 ? { ...t, status: "scheduled" } : t,
                );
                onBlocksChange([...blocks, block]);
              }
              onTasksChange(nextTasks);
              setFabOpen(false);
              setFabScheduleDate(undefined);
              setAppView("scheduler");
            }}
          />
        </BottomSheet>

        {error ? <p className="error">{error}</p> : null}
      </main>
    </SecondClockProvider>
  );
}
