// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Everything that decides whether a toy may run, for how long, and whether it
 * has really stopped. Plain Java with no Android in it, so every rule here is
 * tested without a phone or a toy.
 *
 * The rules:
 *  - Control starts off. Only the owner opens it, and it lasts until she takes it
 *    back or something here stops it. It has no end of its own; every play does.
 *  - A companion's command counts only for the control the owner gave that
 *    companion, and only while it is fresh. One that was on its way when she
 *    pressed STOP belongs to a control that is gone.
 *  - Every play is cut down to the owner's limits and gets an end time before
 *    anything is written. The limits are applied again to every single write.
 *  - A play goes on without the page or the house. When the owner sends a new
 *    message its end may move, never past her limits.
 *  - STOP closes control and sends zero to every part of every toy until each
 *    toy's side answers. It never says "stopped" on hope, or because one of them
 *    answered. A toy that is silent holds up no other.
 *  - Control is one for all her toys. One that connects later joins in. One that
 *    drops or falls silent in the middle of something ends it for all of them.
 *  - A toy that comes back after a lost connection is told zero first.
 *
 * Not thread safe on purpose: ToyHub calls it from the main thread only.
 */
final class ToyGuard {
    /** The way out to one toy. Each call answers how many commands it wrote. */
    interface Port {
        /** A step of this part's own scale. */
        int set(ToyPart part, int step);
        /** This part off, and nothing left behind: a pump lets its air out. */
        int off(ToyPart part);
    }

    interface Clock { long now(); }

    interface Timers {
        Object after(long ms, Runnable work);
        void cancel(Object timer);
    }

    enum Stop { NONE, SENDING, CONFIRMED, UNCONFIRMED, UNREACHABLE }

    enum Refusal { NONE, NO_TOY, NO_PART, CEILING, CONTROL_OFF, STOPPING, BAD_LEVEL, LATE, ASLEEP }

    /** What became of one command. Only LANDED means that the toy's side answered. In the order of what matters most. */
    enum Outcome { LANDED, REPLACED, SILENT, LOST, STOPPED }

    /** Told once, later, never during the call that asked. */
    interface Heard {
        void heard(Outcome outcome);
        /** The same, with the names of the toys that it did not land on. */
        default void heard(Outcome outcome, List<String> missed) { heard(outcome); }
    }

    /** Which toy and which part. Null is all of them, and each toy's own first part. */
    static final class Target {
        static final Target ALL = new Target(null, null);
        final String toy;
        final ToyPart part;

        Target(String toy, ToyPart part) {
            this.toy = toy;
            this.part = part;
        }
    }

    /** One time of being in control. The id is new each time, so an old command never fits. */
    static final class Grant {
        final String id;
        /** Null when the owner keeps it to herself. */
        final String companionId;
        final String name;
        /** Which start of the house it was given under. */
        final String house;

        Grant(String id, String companionId, String name, String house) {
            this.id = id;
            this.companionId = companionId;
            this.name = name;
            this.house = house;
        }
    }

    static final class Answer {
        final Refusal refusal;
        final int level;
        final long ms;
        final boolean lowered;
        final boolean shortened;

        private Answer(Refusal refusal, int level, long ms, boolean lowered, boolean shortened) {
            this.refusal = refusal;
            this.level = level;
            this.ms = ms;
            this.lowered = lowered;
            this.shortened = shortened;
        }

        static Answer no(Refusal why) { return new Answer(why, 0, 0, false, false); }

        boolean sent() { return refusal == Refusal.NONE; }
    }

    /** How often zero goes out while nothing has answered. */
    static final long RETRY_FAST_MS = 400;
    static final long RETRY_SLOW_MS = 2_000;
    /** After this long with no answer the owner is told to stop it by hand. */
    static final long GIVE_UP_HOPE_MS = 5_000;
    /**
     * At most five rounds of writes a second to a toy, and only when a level
     * really changes. A round also waits for the answers to the one before it,
     * so there is never a queue: STOP's zero is always next in line.
     */
    static final long STEP_MS = 200;
    /** An answer this late counts as lost, and the level is written again. */
    static final long PATIENCE_MS = 1_000;
    /** This many lost in a row and the play is over: a toy that doesn't answer may not be steered. */
    static final int MOST_LOST = 5;
    /** For this long an answer may still be one that was given up on. */
    static final long LATE_ANSWER_MS = 3_000;
    /** How long somebody waits to hear that the toy took a play. */
    static final long HEAR_MS = 5_000;
    /** The way down at the end of a play. */
    static final long FADE_MS = 3_000;
    static final long FADE_BACK_MS = 1_500;

    private final Clock clock;
    private final Timers timers;
    private final Runnable changed;
    /** By the id the SDK knows it by. One that is out of reach stays only while it may still be running. */
    private final Map<String, ToyUnit> toys = new LinkedHashMap<>();
    private final ToyUnit.Room room = new ToyUnit.Room() {
        @Override public void fellSilent(ToyUnit toy) { stop("no-answer"); }
        @Override public void mayStillRun(ToyUnit toy) { endForAll("no-answer", toy); }
        @Override public void changed() { changed.run(); }
    };

    private ToyLimits limits;
    /** Control is on. It has no end of its own: it lasts until she takes it back, or until something here stops it. */
    private boolean open = false;
    private Grant grant = null;
    /** STOP was pressed with no toy there at all. */
    private boolean stoppedNothing = false;

    ToyGuard(Clock clock, Timers timers, ToyLimits limits, Runnable changed) {
        this.clock = clock;
        this.timers = timers;
        this.limits = limits;
        this.changed = changed;
    }

    // ── What the owner does ─────────────────────────────────────────────

    /** Control on, until the owner takes it back. False when it may not open. */
    boolean open(Grant to) {
        if (!canOpen()) return false;
        grant = to;
        open = true;
        stoppedNothing = false;
        for (ToyUnit toy : toys.values()) toy.begin();
        changed.run();
        return true;
    }

    /** Not while anything is still stopping or may be running out of reach, whichever toy it is. */
    boolean canOpen() {
        boolean one = false;
        for (ToyUnit toy : toys.values()) {
            if (toy.ready()) one = true;
            // One that never answered its first zero is left out, and holds up no other.
            else if (!toy.greeting()) return false;
        }
        return one;
    }

    /** New limits apply at once, to what is already running too. */
    void setLimits(ToyLimits next) {
        limits = next;
        long latest = clock.now() + next.commandSeconds * 1000L;
        for (ToyUnit toy : toys.values()) toy.setLimits(next, latest);
        changed.run();
    }

    /**
     * STOP. Control closes first, so nothing sent later can start anything
     * again, and then zero goes out to every toy until each has answered.
     */
    void stop(String reason) { stop(reason, null); }

    void stop(String reason, Heard heard) {
        close();
        stoppedNothing = !isLinked();
        Together all = heard == null ? null : new Together(heard, toys.size());
        for (ToyUnit toy : list()) toy.stop(reason, all == null ? null : all.of(toy));
        if (heard != null && toys.isEmpty()) timers.after(0, () -> heard.heard(Outcome.LOST, Collections.emptyList()));
        changed.run();
    }

    private void close() {
        open = false;
        grant = null;
    }

    /** One toy dropped or went silent in the middle of something: that is no time for the others to go on. */
    private void endForAll(String reason, ToyUnit but) {
        close();
        for (ToyUnit toy : list()) {
            // One that is already being stopped goes on with that. Starting over would only keep them all from finishing.
            if (toy != but && toy.isLinked() && toy.stopState() != Stop.SENDING && toy.stopState() != Stop.UNCONFIRMED) toy.stop(reason, null);
        }
    }

    /** Off, but control stays as it was. Zero needs nobody's leave. */
    void quiet(Heard heard) { quiet(null, heard); }

    /** Only this toy, or all of them. */
    void quiet(String name, Heard heard) {
        List<ToyUnit> on = new ArrayList<>();
        for (ToyUnit toy : toys.values()) if (name == null || toy.name.equals(name)) on.add(toy);
        if (on.isEmpty()) {
            timers.after(0, () -> heard.heard(Outcome.LOST, Collections.emptyList()));
            return;
        }
        Together all = new Together(heard, on.size());
        for (ToyUnit toy : on) toy.quiet(all.of(toy));
        changed.run();
    }

    // ── Commands ────────────────────────────────────────────────────────

    Answer run(String grantId, long before, ToyPlay wanted, Heard heard) { return run(grantId, before, wanted, Target.ALL, heard); }

    /** A companion's play. `before` is on this phone's own clock. */
    Answer run(String grantId, long before, ToyPlay wanted, Target on, Heard heard) {
        Refusal no = notTheirs(grantId, before);
        if (no != Refusal.NONE) return Answer.no(no);
        if (wanted == null) return Answer.no(Refusal.BAD_LEVEL);
        return start(wanted, on, heard);
    }

    /**
     * The owner sent this companion a new message, so what he plays may go on
     * for her whole limit again. It never starts anything and never makes a play
     * longer than it was meant to be.
     */
    void renew(String grantId, long before) {
        if (notTheirs(grantId, before) != Refusal.NONE) return;
        long until = clock.now() + limits.commandSeconds * 1000L;
        for (ToyUnit toy : toys.values()) toy.renew(until);
        changed.run();
    }

    private Refusal notTheirs(String grantId, long before) {
        if (!isLinked()) return Refusal.NO_TOY;
        Grant now = grant();
        if (now == null || now.companionId == null || !now.id.equals(grantId)) return Refusal.CONTROL_OFF;
        return clock.now() > before ? Refusal.LATE : Refusal.NONE;
    }

    Answer command(int wanted, long wantedMs) { return command(wanted, wantedMs, Target.ALL); }

    /** The owner's own hand: one level for a while. */
    Answer command(int wanted, long wantedMs, Target on) {
        if (wanted < 0 || wanted > ToyLimits.TOP_LEVEL || wantedMs < 0) return Answer.no(Refusal.BAD_LEVEL);
        if (wanted > 0 && wantedMs > 0) return start(ToyPlay.steady(wanted, wantedMs, null), on, null);
        Refusal no = notNow();
        if (no != Refusal.NONE) return Answer.no(no);
        quiet(on.toy, outcome -> {});
        return new Answer(Refusal.NONE, 0, 0, false, false);
    }

    /** A whole play of her own, by her own finger. */
    Answer command(ToyPlay wanted, Target on) { return start(wanted, on, null); }

    private Refusal notNow() {
        if (!isLinked()) return Refusal.NO_TOY;
        Stop now = stopState();
        if (now == Stop.SENDING || now == Stop.UNCONFIRMED) return Refusal.STOPPING;
        return isOpen() ? Refusal.NONE : Refusal.CONTROL_OFF;
    }

    /** Takes over from whatever is playing there, at the level it is at. */
    private Answer start(ToyPlay next, Target on, Heard heard) {
        if (next == null) return Answer.no(Refusal.BAD_LEVEL);
        Refusal no = notNow();
        if (no != Refusal.NONE) return Answer.no(no);

        Map<ToyUnit, ToyPart> chosen = new LinkedHashMap<>();
        List<String> missed = new ArrayList<>();
        Refusal why = Refusal.NO_TOY;
        for (ToyUnit toy : toys.values()) {
            if (!toy.isLinked() || (on.toy != null && !toy.name.equals(on.toy))) continue;
            ToyPart part = on.part == null ? toy.parts.get(0) : on.part;
            if (!toy.parts.contains(part)) {
                if (why == Refusal.NO_TOY) why = Refusal.NO_PART;
            } else if (!toy.reaches(part)) {
                why = Refusal.CEILING;
                missed.add(toy.name);
            } else if (!toy.ready()) {
                why = Refusal.STOPPING;
                missed.add(toy.name);
            } else {
                chosen.put(toy, part);
            }
        }
        if (chosen.isEmpty()) return Answer.no(why);

        long wants = next.wantsMs();
        long ms = Math.min(wants, limits.commandSeconds * 1000L);
        double scale = scaleFor(next, limits);
        Together all = heard == null ? null : new Together(heard, chosen.size());
        if (all != null) all.missed.addAll(missed);
        for (Map.Entry<ToyUnit, ToyPart> one : chosen.entrySet()) {
            one.getKey().start(Collections.singletonList(one.getValue()), on.part == null, next, ms, scale, all == null ? null : all.of(one.getKey()));
        }
        changed.run();
        return new Answer(Refusal.NONE, (int) Math.round(next.top() * scale), ms, scale < 1, next.repeat > 0 && ms < wants);
    }

    /** A play that goes higher than she allows is made smaller as a whole, so it keeps its shape. */
    static double scaleFor(ToyPlay wanted, ToyLimits limits) {
        double top = wanted.top();
        return top > limits.level ? limits.level / top : 1;
    }

    /** Several toys, one answer: it landed only when it landed on every one of them. */
    private static final class Together {
        private final Heard heard;
        private int left;
        private Outcome worst = Outcome.LANDED;
        final Set<String> missed = new LinkedHashSet<>();

        Together(Heard heard, int toys) {
            this.heard = heard;
            this.left = toys;
        }

        Heard of(ToyUnit toy) {
            return outcome -> {
                if (outcome != Outcome.LANDED) missed.add(toy.name);
                if (outcome.compareTo(worst) > 0) worst = outcome;
                if (--left == 0) heard.heard(worst, new ArrayList<>(missed));
            };
        }
    }

    // ── What the toys' side tells us ────────────────────────────────────

    /** It connected, or came back. It is told zero before anything else. */
    void linked(String id, String name, List<ToyPart> parts, Port port) {
        if (parts.isEmpty()) return;
        ToyUnit before = toys.get(id);
        if (before != null && before.isLinked()) return;
        ToyUnit toy = new ToyUnit(name, parts, port, clock, timers, limits, room);
        if (before != null && before.mayBeRunningUnlinked()) toy.wasLeftRunning();
        toys.put(id, toy);
        toy.linked();
        changed.run();
    }

    void lost(String id) {
        ToyUnit toy = toys.get(id);
        if (toy == null || !toy.isLinked()) return;
        boolean midway = toy.lost();
        if (!toy.mayBeRunningUnlinked()) toys.remove(id);
        if (midway) endForAll("lost", toy);
        else if (!isLinked()) close();
        changed.run();
    }

    void answered(String id) {
        ToyUnit toy = toys.get(id);
        if (toy != null && toy.isLinked()) toy.answered();
    }

    /** The owner has seen that a toy went out of reach, and dealt with it. */
    void clearedByHand() {
        toys.values().removeIf(toy -> !toy.isLinked());
        stoppedNothing = false;
        changed.run();
    }

    // ── Reading it ──────────────────────────────────────────────────────

    private List<ToyUnit> list() { return new ArrayList<>(toys.values()); }

    /** Null when it isn't here. */
    ToyUnit toy(String id) { return toys.get(id); }
    ToyLimits limits() { return limits; }
    boolean isOpen() { return open; }
    /** Who has control, or null. */
    Grant grant() { return grant; }

    boolean isLinked() {
        for (ToyUnit toy : toys.values()) if (toy.isLinked()) return true;
        return false;
    }

    boolean mayBeRunningUnlinked() {
        for (ToyUnit toy : toys.values()) if (toy.mayBeRunningUnlinked()) return true;
        return false;
    }

    /** The names of the toys that are out of reach and may still be on. */
    List<String> outOfReach() {
        List<String> names = new ArrayList<>();
        for (ToyUnit toy : toys.values()) if (toy.mayBeRunningUnlinked()) names.add(toy.name);
        return names;
    }

    /** Nothing is left that STOP could still be sent to. */
    boolean onlyOutOfReach() {
        if (!mayBeRunningUnlinked() || isOpen()) return false;
        for (ToyUnit toy : toys.values()) if (toy.isLinked() && toy.busy()) return false;
        return true;
    }

    /** The strongest level written anywhere, out of 20. */
    int level() {
        int top = 0;
        for (ToyUnit toy : toys.values()) top = Math.max(top, toy.level());
        return top;
    }

    /** The play that started last, for the pill and the drawing. Null while nothing plays. */
    ToyUnit.Doing lead() {
        ToyUnit.Doing lead = null;
        for (ToyUnit toy : toys.values()) for (ToyUnit.Doing one : toy.doing()) if (lead == null || one.since > lead.since) lead = one;
        return lead;
    }

    ToyPlay play() {
        ToyUnit.Doing lead = lead();
        return lead == null ? null : lead.play;
    }

    /** The toy whose stop there is most to say about. Null when there is nothing to say. */
    private ToyUnit news() {
        ToyUnit most = null;
        for (ToyUnit toy : toys.values()) {
            // A toy that joins in and gets its first zero is no news to whoever is playing.
            if (toy.greeting() && isOpen()) continue;
            if (weight(toy) > 0 && (most == null || weight(toy) > weight(most))) most = toy;
        }
        return most;
    }

    private static int weight(ToyUnit toy) {
        switch (toy.stopState()) {
            case UNCONFIRMED: return 6;
            case UNREACHABLE: return 5;
            case SENDING: return toy.greeting() ? 1 : 4;
            case CONFIRMED: return toy.greeting() ? 2 : 3;
            default: return 0;
        }
    }

    /** "Confirmed" only when it is true of every toy. */
    Stop stopState() {
        ToyUnit news = news();
        return news != null ? news.stopState() : stoppedNothing && !isLinked() ? Stop.UNREACHABLE : Stop.NONE;
    }

    String stopReason() {
        ToyUnit news = news();
        return news == null ? null : news.stopReason();
    }

    /** Something plays or is being stopped, on any of them. */
    boolean busy() {
        for (ToyUnit toy : toys.values()) if (toy.busy()) return true;
        return false;
    }

    /** True once every command written so far has been answered. */
    boolean confirmed() {
        for (ToyUnit toy : toys.values()) if (!toy.confirmed()) return false;
        return true;
    }

    /** While this is true, STOP has to be on screen. */
    boolean active() {
        if (isOpen()) return true;
        for (ToyUnit toy : toys.values()) if (toy.busy() || toy.mayBeRunningUnlinked()) return true;
        return false;
    }

    /** The zero every fresh connection starts with. Nothing was running, so it is not news. */
    boolean onlyGreeting() {
        if (isOpen()) return false;
        for (ToyUnit toy : toys.values()) {
            if ((toy.busy() || toy.mayBeRunningUnlinked()) && !(toy.greeting() && toy.stopState() == Stop.SENDING)) return false;
        }
        return stopState() == Stop.SENDING;
    }
}
