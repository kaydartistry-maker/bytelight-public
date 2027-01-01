// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import android.app.Application;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * The one place the toys live while the app runs: it holds the SDK, the rules
 * (ToyGuard) and whoever is showing them. It belongs to the process and not to
 * the page or the screen, so STOP and every end time work with the page asleep,
 * frozen or gone.
 *
 * Everything here runs on the main thread.
 */
public final class ToyHub {
    private static final String TAG = "BytelightToys";
    private static final String STORE = "bytelight_toys";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final long LOCK_TEST_MS = 2 * 60_000L;
    private static final long BATTERY_AFTER_MS = 2_500;
    private static final long REACH_EVERY_MS = 3_000;
    private static final long REACH_FOR_MS = 10 * 60_000L;
    /** One of hers was found. The others get this long to be found too, and then they are connected. */
    private static final long FOUND_MORE_MS = 2_000;
    private static ToyHub only;

    /** Told after anything changes. */
    public interface Watcher { void onToysChanged(); }

    private final Application app;
    private final SharedPreferences store;
    private final ToyDriver driver;
    private final ToyGuard guard;
    private final List<Watcher> watchers = new ArrayList<>();
    private final Map<String, String> found = new LinkedHashMap<>();

    private final Runnable lockTestOver = this::endLockTest;
    private final Runnable reachAgain = this::reachAgain;
    private final Runnable lookAgain = this::lookAgain;
    private final Runnable foundEnough = this::foundEnough;
    /** New each time the app starts, so the house can tell two phones apart, and an old line from a new one. */
    private final String phone = UUID.randomUUID().toString();
    /** The same for as long as the app is installed: then the house knows that a new start took the place of an old one. */
    private final String device;
    private boolean started = false;
    private boolean searching = false;
    /** She pressed the button with a toy already here, so she wants to see everything that is near. */
    private boolean searchingForMore = false;
    private boolean appOnScreen = false;
    /** Waiting for STOP's notice to be up. */
    private ToyGuard.Grant openWhenServiceIsUp = null;
    /** Every toy that really connected once, by id, each with a name of its own. The app looks for these by itself. */
    private final Map<String, String> known = new LinkedHashMap<>();
    /** She pressed Disconnect on these, so they aren't called back until she connects them or opens the app again. */
    private final Set<String> letGo = new HashSet<>();
    private boolean letGoOnceStopped = false;
    /** What is connected, on its way, or being called back. */
    private final Map<String, OneToy> toys = new LinkedHashMap<>();
    /** Found, and waiting for their turn: one connection at a time. */
    private final ArrayDeque<String> next = new ArrayDeque<>();
    private long eagerSince = 0;
    private boolean testingLock = false;
    private String problem = null;

    private static final class OneToy {
        final String id;
        String name;
        ToyDriver.Link link = null;
        /** Until when it is still being called back, after it dropped out while running. 0 is not. */
        long reachUntil = 0;
        long reachedAt = 0;
        Integer battery = null;
        boolean batteryRough = false;
        Boolean stopsWhenLinkDrops = null;
        Boolean resumesLastLevel = null;

        OneToy(String id, String name) {
            this.id = id;
            this.name = name;
        }
    }

    /** Call from the main thread. */
    public static ToyHub get(Context context) {
        if (only == null) only = new ToyHub((Application) context.getApplicationContext());
        return only;
    }

    private ToyHub(Application app) {
        this.app = app;
        this.store = app.getSharedPreferences(STORE, Context.MODE_PRIVATE);
        this.driver = loadDriver(app);
        String kept = store.getString("device", null);
        this.device = kept == null ? UUID.randomUUID().toString() : kept;
        if (kept == null) store.edit().putString("device", device).apply();
        readKnown();
        this.guard = new ToyGuard(
            SystemClock::elapsedRealtime,
            new ToyGuard.Timers() {
                @Override public Object after(long ms, Runnable work) {
                    MAIN.postDelayed(work, ms);
                    return work;
                }
                @Override public void cancel(Object timer) {
                    if (timer != null) MAIN.removeCallbacks((Runnable) timer);
                }
            },
            keptLimits(),
            this::changed
        );
    }

    /**
     * What she set, or the starting ones. Before plays, the longest was 30
     * seconds unless she said otherwise, and a phone that lived with that keeps
     * it: only her own tap makes a limit bigger.
     */
    private ToyLimits keptLimits() {
        boolean older = store.contains("toyId") || store.contains("toys") || store.contains("level") || store.contains("lockTest");
        ToyLimits kept = ToyLimits.of(
            store.getInt("level", ToyLimits.STARTING.level),
            store.getInt("commandSeconds", older ? 30 : ToyLimits.STARTING.commandSeconds)
        );
        keep(kept);
        return kept;
    }

    private void readKnown() {
        String kept = store.getString("toys", null);
        if (kept != null) {
            try {
                JSONArray all = new JSONArray(kept);
                for (int i = 0; i < all.length(); i++) {
                    JSONObject toy = all.getJSONObject(i);
                    known.put(toy.getString("id"), ToyWords.own(toy.getString("name"), known.values()));
                }
            } catch (JSONException broken) {
                Log.e(TAG, "The kept list of toys could not be read");
            }
            return;
        }
        // From when the app knew one toy.
        String id = store.getString("toyId", null);
        if (id != null) known.put(id, ToyWords.own(store.getString("toyName", null), known.values()));
    }

    private void keepKnown() {
        JSONArray all = new JSONArray();
        try {
            for (Map.Entry<String, String> toy : known.entrySet()) all.put(new JSONObject().put("id", toy.getKey()).put("name", toy.getValue()));
        } catch (JSONException impossible) {
            return;
        }
        store.edit().putString("toys", all.toString()).remove("toyId").remove("toyName").apply();
    }

    private void keep(ToyLimits limits) {
        store.edit()
            .putInt("level", limits.level)
            .putInt("commandSeconds", limits.commandSeconds)
            .remove("windowMinutes")
            .apply();
    }

    SharedPreferences store() { return store; }

    /** The way out to one toy. */
    private ToyGuard.Port port(String id) {
        return new ToyGuard.Port() {
            @Override public int set(ToyPart part, int step) { return write(() -> driver.set(id, part, step)); }
            @Override public int off(ToyPart part) { return write(() -> driver.off(id, part)); }
        };
    }

    private interface Write { int go(); }

    private int write(Write work) {
        try {
            return work.go();
        } catch (RuntimeException refused) {
            // Nothing was written, so nothing will be answered, and the guard
            // keeps asking. The message is not logged: it is the SDK's.
            Log.e(TAG, "The toy's SDK refused a command: " + refused.getClass().getSimpleName());
            return 0;
        }
    }

    /** The SDK's half is only in builds that were given the SDK file. */
    private static ToyDriver loadDriver(Application app) {
        try {
            return (ToyDriver) Class.forName("com.bytelight.phone.toys.LovenseDriver")
                .getConstructor(Application.class)
                .newInstance(app);
        } catch (ClassNotFoundException notInThisBuild) {
            return null;
        } catch (ReflectiveOperationException | LinkageError broken) {
            Log.e(TAG, "The toy SDK is in this build but would not load: " + broken.getClass().getSimpleName());
            return null;
        }
    }

    // ── Watching ────────────────────────────────────────────────────────

    public void watch(Watcher watcher) { if (!watchers.contains(watcher)) watchers.add(watcher); }
    public void unwatch(Watcher watcher) { watchers.remove(watcher); }

    private void changed() {
        for (OneToy toy : new ArrayList<>(toys.values())) {
            if (toy.reachUntil > 0 && !maybeRunning(toy.id)) stopReaching(toy);
        }
        if (!guard.active() && !testingLock && openWhenServiceIsUp == null) ToyService.stop(app);
        if (letGoOnceStopped && !guard.active()) {
            letGoOnceStopped = false;
            for (OneToy toy : new ArrayList<>(toys.values())) if (letGo.contains(toy.id)) release(toy);
        }
        for (Watcher watcher : new ArrayList<>(watchers)) watcher.onToysChanged();
    }

    // ── Setting up ──────────────────────────────────────────────────────

    public boolean hasSdk() { return driver != null; }
    public boolean isStarted() { return started; }

    void start(String token) {
        if (driver == null || started) return;
        try {
            driver.start(token, new FromToy());
            started = true;
            problem = null;
        } catch (RuntimeException refused) {
            Log.e(TAG, "The toy SDK would not start: " + refused.getClass().getSimpleName());
            problem = "sdk-start";
        }
        wake();
        changed();
    }

    /** She pressed "Look for toys", or "Look for another toy". */
    void search() {
        problem = null;
        boolean more = guard.isLinked();
        look();
        if (searching) searchingForMore = more;
        changed();
    }

    private void look() {
        // A search during a connection silently drops it (SDK docs), and nothing may get in the way of a toy that moves.
        if (!started || searching || connecting() != null || reaching() || guard.busy()) return;
        found.clear();
        next.clear();
        searching = true;
        searchingForMore = false;
        try {
            driver.search();
        } catch (RuntimeException refused) {
            Log.e(TAG, "The toy SDK would not search: " + refused.getClass().getSimpleName());
            searching = false;
            problem = "search";
            lookLater();
        }
    }

    private void endSearch() {
        MAIN.removeCallbacks(foundEnough);
        if (!searching) return;
        driver.stopSearch();
        searching = false;
    }

    // ── Her own toys, by themselves ─────────────────────────────────────

    boolean knowsAToy() { return !known.isEmpty(); }

    /** The app came up, or she opened the Toys page: look right away, and often for a while. */
    void wake() {
        eagerSince = SystemClock.elapsedRealtime();
        MAIN.removeCallbacks(lookAgain);
        lookAgain();
    }

    /** She wants them back after pressing Disconnect. */
    void takeBack() { letGo.clear(); }

    private boolean isMissing(String id) { return known.containsKey(id) && !letGo.contains(id) && !toys.containsKey(id); }

    private boolean oneIsMissing() {
        for (String id : known.keySet()) if (isMissing(id)) return true;
        return false;
    }

    private void lookAgain() {
        long since = SystemClock.elapsedRealtime() - eagerSince;
        boolean busy = searching || connecting() != null || reaching() || guard.busy();
        if (!AutoConnect.mayLook(started, oneIsMissing(), appOnScreen, guard.isLinked(), since, busy)) {
            // A play ends by itself, and then there may be another toy to call.
            if (busy && started && oneIsMissing() && appOnScreen) lookLater();
            return;
        }
        look();
        changed();
    }

    /** Every way a search or a connection can end comes through here. */
    private void lookLater() {
        MAIN.removeCallbacks(lookAgain);
        MAIN.postDelayed(lookAgain, AutoConnect.pause(SystemClock.elapsedRealtime() - eagerSince));
    }

    /** Hers was found. The search ends, and everything that was found of hers is connected in turn. */
    private void foundEnough() {
        endSearch();
        connectNext();
        changed();
    }

    /** Stop looking for it, until she connects it by hand again. Null is all of them. */
    void forget(String id) {
        if (id == null) known.clear(); else known.remove(id);
        keepKnown();
        disconnect(id);
        changed();
    }

    /** The one whose connection is under way. Null when there is none. */
    private OneToy connecting() {
        for (OneToy toy : toys.values()) if (toy.link == ToyDriver.Link.CONNECTING) return toy;
        return null;
    }

    private boolean isReady(String id) {
        OneToy toy = toys.get(id);
        return toy != null && toy.link == ToyDriver.Link.READY;
    }

    /** She tapped one in the list. */
    void connect(String id) {
        if (!started || !found.containsKey(id) || isReady(id)) return;
        letGo.remove(id);
        problem = null;
        endSearch();
        next.remove(id);
        next.addFirst(id);
        connectNext();
        changed();
    }

    /** One at a time: what the SDK does with two connections at once is not in its README. */
    private void connectNext() {
        if (!started || searching || connecting() != null) return;
        while (!next.isEmpty()) {
            String id = next.poll();
            if (isReady(id) || letGo.contains(id)) continue;
            OneToy toy = toys.get(id);
            if (toy == null) toys.put(id, toy = new OneToy(id, known.containsKey(id) ? known.get(id) : ToyWords.own(found.get(id), taken(id))));
            begin(toy);
            return;
        }
    }

    private void begin(OneToy toy) {
        toy.link = ToyDriver.Link.CONNECTING;
        toy.battery = null;
        toy.stopsWhenLinkDrops = null;
        toy.resumesLastLevel = null;
        driver.connect(toy.id);
    }

    /** The names her other toys go by. */
    private Set<String> taken(String but) {
        Set<String> names = new HashSet<>();
        for (Map.Entry<String, String> one : known.entrySet()) if (!one.getKey().equals(but)) names.add(one.getValue());
        for (OneToy one : toys.values()) if (!one.id.equals(but)) names.add(one.name);
        return names;
    }

    /**
     * Let a toy go. Null is all of them. One that is moving is stopped first,
     * and everything with it, and only let go once that landed.
     */
    void disconnect(String id) {
        boolean moving = false;
        for (OneToy toy : new ArrayList<>(toys.values())) {
            if (id != null && !id.equals(toy.id)) continue;
            letGo.add(toy.id);
            ToyUnit unit = guard.toy(toy.id);
            if (unit != null && unit.isLinked() && unit.busy()) moving = true;
        }
        if (moving) {
            letGoOnceStopped = true;
            stop("disconnect");
            return;
        }
        for (OneToy toy : new ArrayList<>(toys.values())) if (id == null || id.equals(toy.id)) release(toy);
    }

    /** Close every link without her asking for it, so the toys are called back next time. */
    void release() {
        for (OneToy toy : new ArrayList<>(toys.values())) release(toy);
    }

    private void release(OneToy toy) {
        if (toys.remove(toy.id) == null) return;
        if (toy.link != null) driver.disconnect(toy.id);
        guard.lost(toy.id);
        connectNext();
        changed();
    }

    // ── One that dropped out while it may still be running ──────────────

    private boolean maybeRunning(String id) {
        ToyUnit unit = guard.toy(id);
        return unit != null && unit.mayBeRunningUnlinked();
    }

    private boolean reaching() {
        for (OneToy toy : toys.values()) if (toy.reachUntil > 0) return true;
        return false;
    }

    /**
     * The link dropped while the toy may still be running. Nothing can stop it
     * until it is back, so it is called back, and told zero first when it answers.
     */
    private void reach(OneToy toy) {
        if (toy.reachUntil == 0) toy.reachUntil = SystemClock.elapsedRealtime() + REACH_FOR_MS;
        reachLater();
    }

    private void reachLater() {
        MAIN.removeCallbacks(reachAgain);
        MAIN.postDelayed(reachAgain, REACH_EVERY_MS);
    }

    /** The one that has waited longest is called. */
    private void reachAgain() {
        if (!reaching()) return;
        long now = SystemClock.elapsedRealtime();
        OneToy first = null;
        for (OneToy toy : new ArrayList<>(toys.values())) {
            if (toy.reachUntil == 0 || toy.link == ToyDriver.Link.READY) continue;
            if (now >= toy.reachUntil) { stopReaching(toy); continue; }
            if (first == null || toy.reachedAt < first.reachedAt) first = toy;
        }
        if (first == null) return;
        if (searching) endSearch();
        if (connecting() == null) {
            first.reachedAt = now;
            begin(first);
            changed();
        }
        // Another one may be on its way now. This comes back for the rest either way.
        reachLater();
    }

    private void stopReaching(OneToy toy) {
        if (toy.reachUntil == 0) return;
        toy.reachUntil = 0;
        if (toy.link != ToyDriver.Link.READY) {
            if (toy.link == ToyDriver.Link.CONNECTING) driver.disconnect(toy.id);
            toys.remove(toy.id);
            // She has it in her hand, most likely, and may switch it on again.
            eagerSince = SystemClock.elapsedRealtime();
        }
        lookLater();
    }

    /** Only while nothing runs: the reading is rough then, and its answer could be mistaken for STOP's. */
    void askBattery() {
        if (guard.active()) return;
        for (OneToy toy : toys.values()) if (toy.link == ToyDriver.Link.READY) driver.askBattery(toy.id);
    }

    // ── Control ─────────────────────────────────────────────────────────

    /** The owner said yes on Android's own prompt. Control opens once STOP's notice is up. */
    void open(String companionId, String name, String house) {
        if (!guard.canOpen()) return;
        openWhenServiceIsUp = new ToyGuard.Grant(UUID.randomUUID().toString(), companionId, name, house);
        if (!ToyService.start(app)) serviceRefused();
    }

    void serviceIsUp() {
        ToyGuard.Grant to = openWhenServiceIsUp;
        if (to != null) {
            openWhenServiceIsUp = null;
            guard.open(to);
        }
        checkAway();
    }

    void serviceRefused() {
        openWhenServiceIsUp = null;
        testingLock = false;
        problem = "service";
        if (guard.active()) guard.stop("service");
        changed();
    }

    ToyGuard.Answer command(int level, long ms, ToyGuard.Target on) { return guard.command(level, ms, on); }

    ToyGuard.Answer run(String grant, long before, ToyPlay play, ToyGuard.Target on, ToyGuard.Heard heard) {
        // Asleep like that, Android lets the processor stop, and with it every end time.
        if (ToyPhone.asleep(app)) return ToyGuard.Answer.no(ToyGuard.Refusal.ASLEEP);
        return guard.run(grant, before, play, on, heard);
    }

    /** She sent the companion who has control a new message. */
    void renew(String grant, long before) { guard.renew(grant, before); }

    /** One of her own saved ones, or one she just drew. */
    ToyGuard.Answer play(ToyPlay play, ToyGuard.Target on) { return guard.command(play, on); }

    /** STOP on the pill. Out of reach there is nothing left to send: then the press says she has switched it off. */
    void pressedStop() {
        if (guard.onlyOutOfReach()) guard.clearedByHand();
        else stop("owner");
    }

    void wear(String surface, String ink, String accent) {
        ToyLook.keep(store, surface, ink, accent);
        changed();
    }

    /** Off, and whoever has control keeps it. */
    void quiet(String toy, ToyGuard.Heard heard) { guard.quiet(toy, heard); }

    public void stop(String reason) { stop(reason, null); }

    void stop(String reason, ToyGuard.Heard heard) {
        openWhenServiceIsUp = null;
        guard.stop(reason, heard);
    }

    /** Stop only if there is anything to stop: for a page that reloads, a screen that goes. */
    public void stopIfActive(String reason) {
        if (openWhenServiceIsUp != null || guard.active()) stop(reason);
    }

    /** She closed the app. The next time she opens it is a fresh start for connecting, too. */
    public void appClosed() {
        letGo.clear();
        stopIfActive("closed");
    }

    void clearedByHand() { guard.clearedByHand(); }

    ToyLimits limits() { return guard.limits(); }

    void setLimits(ToyLimits next) {
        keep(next);
        guard.setLimits(next);
    }

    // ── Being away from the app ─────────────────────────────────────────

    public void setAppOnScreen(boolean onScreen) {
        appOnScreen = onScreen;
        if (onScreen) {
            wake();
        } else if (searching) {
            endSearch();
            connectNext();
        }
        checkAway();
        changed();
    }

    boolean isAppOnScreen() { return appOnScreen; }

    /** Every time she leaves, locks, unlocks or a setting may have moved. */
    void checkAway() {
        if (!guard.active()) return;
        String why = AwayRules.whyStop(
            appOnScreen,
            ToyPhone.screenOn(app),
            ToyPhone.locked(app),
            ToyFloat.allowed(app),
            ToyPhone.noticeAllowed(app),
            lockTestPassed()
        );
        if (why != null && guard.isOpen()) stop(why);
        // What plays ends while its end can still be kept. Whoever has control keeps it.
        else if (ToyPhone.asleep(app) && guard.lead() != null) guard.quiet(outcome -> {});
    }

    /** She locks the phone and presses STOP there; only that proves it works. */
    void beginLockTest() {
        testingLock = true;
        MAIN.removeCallbacks(lockTestOver);
        MAIN.postDelayed(lockTestOver, LOCK_TEST_MS);
        store.edit().remove("lockTest").apply();
        if (!ToyService.start(app)) serviceRefused();
        changed();
    }

    void endLockTest() {
        MAIN.removeCallbacks(lockTestOver);
        testingLock = false;
        changed();
    }

    boolean isTestingLock() { return testingLock; }

    /** STOP on the notice was pressed. */
    void stopFromNotice() {
        if (ToyPhone.locked(app)) store.edit().putString("lockTest", ToyPhone.noticeSettings(app)).apply();
        endLockTest();
        // Out of reach there is nothing left to send: the press says she has switched it off.
        if (guard.onlyOutOfReach()) guard.clearedByHand();
        else if (guard.active()) stop("owner");
    }

    /** Good only for the notification settings it was done with. */
    private boolean lockTestPassed() {
        return ToyPhone.noticeSettings(app).equals(store.getString("lockTest", null));
    }

    boolean isActive() { return guard.active(); }
    ToyGuard guard() { return guard; }

    // ── What the SDK tells us, brought to the main thread ───────────────

    private final class FromToy implements ToyDriver.Listener {
        @Override public void onFound(String id, String name) {
            MAIN.post(() -> {
                if (id == null || !searching) return;
                found.put(id, name);
                if (isMissing(id) && !next.contains(id)) {
                    next.add(id);
                    boolean more = false;
                    for (String one : known.keySet()) more |= isMissing(one) && !next.contains(one);
                    MAIN.removeCallbacks(foundEnough);
                    // Looking for a new toy goes on to its end, or she would never see it in the list.
                    if (!searchingForMore) MAIN.postDelayed(foundEnough, more ? FOUND_MORE_MS : 0);
                }
                changed();
            });
        }

        @Override public void onSearchDone(String why) {
            MAIN.post(() -> {
                searching = false;
                MAIN.removeCallbacks(foundEnough);
                if (why != null) problem = why;
                else if (problem != null && problem.startsWith("search")) problem = null;
                connectNext();
                if (reaching()) reachLater();
                lookLater();
                changed();
            });
        }

        @Override public void onLink(String id, ToyDriver.Link link, String why) {
            MAIN.post(() -> {
                OneToy toy = id == null ? null : toys.get(id);
                if (toy == null || toy.link == null) return;
                if (link == ToyDriver.Link.READY) {
                    if (toy.link == ToyDriver.Link.READY) return;
                    toy.link = link;
                    toy.reachUntil = 0;
                    problem = null;
                    // Only a toy that really connected, and that this app can move.
                    known.put(id, toy.name);
                    keepKnown();
                    guard.linked(id, toy.name, driver.parts(id), port(id));
                    // Asked for after the first zero, so STOP's answer is not confused with it.
                    driver.setSafety(id);
                    // Once it is quiet. A play may start before she ever looks.
                    MAIN.postDelayed(ToyHub.this::askBattery, BATTERY_AFTER_MS);
                    connectNext();
                    if (reaching()) reachLater();
                    lookLater();
                } else if (link != ToyDriver.Link.CONNECTING) {
                    toy.link = link;
                    guard.lost(id);
                    if (maybeRunning(id)) {
                        // The page already says to switch it off by hand.
                        reach(toy);
                    } else {
                        toy.reachUntil = 0;
                        toys.remove(id);
                        if (link == ToyDriver.Link.FAILED) problem = why == null ? "connect" : why;
                        // Switched off, most likely. She may switch it on again.
                        else eagerSince = SystemClock.elapsedRealtime();
                    }
                    connectNext();
                    lookLater();
                }
                changed();
            });
        }

        @Override public void onBattery(String id, int percent, boolean rough) {
            MAIN.post(() -> {
                if (!isReady(id)) return;
                OneToy toy = toys.get(id);
                toy.battery = Math.max(0, Math.min(100, percent));
                toy.batteryRough = rough;
                changed();
            });
        }

        @Override public void onAnswered(String id) {
            MAIN.post(() -> { if (isReady(id)) guard.answered(id); });
        }

        @Override public void onSafety(String id, boolean stops, boolean resumes) {
            MAIN.post(() -> {
                if (!isReady(id)) return;
                OneToy toy = toys.get(id);
                toy.stopsWhenLinkDrops = stops;
                toy.resumesLastLevel = resumes;
                changed();
            });
        }
    }

    // ── For the page ────────────────────────────────────────────────────

    private static JSONObject playing(ToyUnit.Doing doing, long now) throws JSONException {
        ToyPlay play = doing.play;
        JSONArray phases = new JSONArray();
        for (ToyPlay.Phase phase : play.phases) {
            phases.put(new JSONObject()
                .put("move", phase.move.name().toLowerCase(java.util.Locale.ROOT))
                .put("seconds", phase.seconds)
                .put("from", phase.from)
                .put("to", phase.to)
                .put("beat", phase.beat));
        }
        return new JSONObject()
            .put("phases", phases)
            .put("repeat", play.repeat)
            .put("part", doing.part.word())
            .put("title", play.title == null ? JSONObject.NULL : play.title)
            .put("by", play.by == null ? JSONObject.NULL : play.by)
            .put("msIn", now - doing.since)
            .put("msLeft", Math.max(0, doing.endsAt - now))
            .put("came", doing.from)
            .put("scale", doing.scale);
    }

    private JSONObject describe(OneToy toy, long now) throws JSONException {
        ToyUnit unit = guard.toy(toy.id);
        JSONArray parts = new JSONArray();
        JSONArray doing = new JSONArray();
        if (unit != null) {
            for (ToyPart part : unit.parts) {
                parts.put(new JSONObject().put("part", part.word()).put("steps", part.steps).put("top", part.ceiling(guard.limits().level)));
            }
            for (ToyUnit.Doing one : unit.doing()) {
                doing.put(new JSONObject()
                    .put("part", one.part.word())
                    .put("level", one.level)
                    .put("title", one.play.title == null ? JSONObject.NULL : one.play.title)
                    .put("msLeft", Math.max(0, one.endsAt - now)));
            }
        }
        ToyDriver.Link link = toy.link == null ? ToyDriver.Link.CONNECTING : toy.link;
        return new JSONObject()
            .put("id", toy.id)
            .put("name", toy.name)
            .put("link", word(link))
            .put("parts", parts)
            .put("doing", doing)
            // Connected, but it hasn't answered its first stop, or not yet a later one.
            .put("answers", unit != null && unit.ready())
            .put("battery", toy.battery == null ? JSONObject.NULL : toy.battery)
            .put("batteryRough", toy.batteryRough)
            .put("stopsWhenLinkDrops", toy.stopsWhenLinkDrops == null ? JSONObject.NULL : toy.stopsWhenLinkDrops)
            .put("resumesLastLevel", toy.resumesLastLevel == null ? JSONObject.NULL : toy.resumesLastLevel);
    }

    private static String word(Enum<?> value) { return value.name().toLowerCase(java.util.Locale.ROOT); }

    /** The names of the toys that are here. */
    List<String> names() {
        List<String> names = new ArrayList<>();
        for (OneToy toy : toys.values()) if (toy.link == ToyDriver.Link.READY) names.add(toy.name);
        return names;
    }

    JSONObject state() throws JSONException {
        long now = SystemClock.elapsedRealtime();
        JSONObject out = new JSONObject();
        out.put("phone", phone);
        out.put("device", device);
        out.put("now", now);
        out.put("sdk", driver != null);
        out.put("started", started);
        out.put("searching", searching);
        out.put("problem", problem == null ? JSONObject.NULL : problem);

        JSONArray hers = new JSONArray();
        for (Map.Entry<String, String> toy : known.entrySet()) hers.put(new JSONObject().put("id", toy.getKey()).put("name", toy.getValue()));
        out.put("knownToys", hers);
        // One name and one toy: for a page from before there could be more.
        out.put("known", known.isEmpty() ? JSONObject.NULL : ToyWords.list(new ArrayList<>(known.values())));
        out.put("letGo", !letGo.isEmpty() && !guard.isLinked() && !oneIsMissing());

        JSONArray near = new JSONArray();
        for (Map.Entry<String, String> toy : found.entrySet()) {
            if (toys.containsKey(toy.getKey())) continue;
            String name = known.get(toy.getKey());
            if (name == null) name = toy.getValue();
            near.put(new JSONObject().put("id", toy.getKey()).put("name", name == null ? "Unnamed toy" : name));
        }
        out.put("found", near);

        // That there is a list tells the page that this app can hold several, and send to one or to one part.
        JSONArray here = new JSONArray();
        JSONObject first = null;
        for (OneToy toy : toys.values()) {
            JSONObject one = describe(toy, now);
            here.put(one);
            if (first == null || (toy.link == ToyDriver.Link.READY && !"ready".equals(first.getString("link")))) first = one;
        }
        out.put("toys", here);
        out.put("toy", first == null ? JSONObject.NULL : first);

        ToyLimits limits = guard.limits();
        out.put("limits", new JSONObject()
            .put("level", limits.level)
            .put("commandSeconds", limits.commandSeconds)
            // Only for a page from when control ran on a timer. Nothing here reads it.
            .put("windowMinutes", 60));
        ToyGuard.Grant grant = guard.grant();
        out.put("control", new JSONObject()
            .put("grant", grant == null ? JSONObject.NULL : grant.id)
            .put("companionId", grant == null || grant.companionId == null ? JSONObject.NULL : grant.companionId)
            .put("name", grant == null || grant.name == null ? JSONObject.NULL : grant.name)
            .put("house", grant == null || grant.house == null ? JSONObject.NULL : grant.house)
            .put("open", guard.isOpen())
            .put("canOpen", guard.canOpen())
            .put("untilTaken", true)
            // For that same page: it shows this, and asks again every second.
            .put("msLeft", guard.isOpen() ? 24 * 3_600_000L : 0));
        // Of all that plays, what started last.
        ToyUnit.Doing lead = guard.lead();
        out.put("running", new JSONObject()
            .put("active", guard.active())
            .put("level", guard.level())
            .put("msLeft", lead == null ? 0 : Math.max(0, lead.endsAt - now))
            .put("confirmed", guard.confirmed()));
        // Tells the page that this app can play, and what the curve ahead looks like.
        out.put("plays", true);
        out.put("play", lead == null ? JSONObject.NULL : playing(lead, now));
        out.put("stop", new JSONObject()
            .put("state", guard.stopState().name().toLowerCase(java.util.Locale.ROOT))
            .put("reason", guard.stopReason() == null ? JSONObject.NULL : guard.stopReason())
            .put("mayBeRunning", guard.mayBeRunningUnlinked())
            .put("onlyByHand", guard.onlyOutOfReach())
            .put("outOfReach", new JSONArray(guard.outOfReach())));
        out.put("away", new JSONObject()
            .put("floating", ToyFloat.allowed(app))
            .put("notices", ToyPhone.noticeAllowed(app))
            .put("lockTested", lockTestPassed())
            .put("testing", testingLock));
        return out;
    }
}
