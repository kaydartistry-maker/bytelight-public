// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * One toy of the owner's: what plays on each of its parts, what was written to
 * it, and whether it has really stopped. ToyGuard owns it and decides who may
 * play; this keeps the end times, the ceiling of every write, and zero.
 *
 * Nothing here can hold up another toy: each has its own writes, answers and
 * timers.
 */
final class ToyUnit {
    /** What ToyGuard has to hear about. */
    interface Room {
        /** It stopped answering in the middle of a play. */
        void fellSilent(ToyUnit toy);
        /** It didn't answer an ordinary end either, so it may still be running. */
        void mayStillRun(ToyUnit toy);
        void changed();
    }

    /** One part, and what plays on it. Without a play it is on its way to nothing. */
    private static final class Lane {
        final ToyPart part;
        ToyPlay play;
        long since;
        double from;
        double scale = 1;
        /** The way down at its end, in ms. */
        long fade;
        double fadedTo = 1;
        long fadedAt;
        long endsAt;
        Object endTimer;
        /** Out of 20, before it was made a step, so the next play starts exactly there. */
        double exact;
        /** The last step written. */
        int step;
        long steppedAt = Long.MIN_VALUE / 2;
        /** What it is at now has still to be written, or written again. */
        boolean unwritten = true;

        Lane(ToyPart part) { this.part = part; }
    }

    /** Raising the pump again sooner than this would only restart its first breath. */
    static final long PUMP_REST_MS = 3_000;
    /** Zero for several parts goes out together this many times, and then part by part. */
    static final int BURSTS = 3;
    /**
     * How long one part is asked before the next one is. Longer than an answer
     * can be late, so in the end whatever answers can only be this part.
     */
    static final long ASK_MS = ToyGuard.LATE_ANSWER_MS + ToyGuard.PATIENCE_MS;
    private static final long NEVER = Long.MAX_VALUE;

    final String name;
    /** What there is to choose from, its first part first. */
    final List<ToyPart> parts;
    /** Everything that can move, one command each. STOP goes to every one of these, and each has to answer. */
    private final List<ToyPart> all;
    private final ToyGuard.Port port;
    private final ToyGuard.Clock clock;
    private final ToyGuard.Timers timers;
    private final Room room;

    private final Map<ToyPart, Lane> lanes = new EnumMap<>(ToyPart.class);
    private ToyLimits limits;
    private boolean linked = false;
    private boolean mayBeRunningUnlinked = false;
    private ToyGuard.Stop stop = ToyGuard.Stop.NONE;
    private String stopReason = null;

    // Answers do not say which command they belong to, only that one landed. So
    // they are counted: zero has landed once the answers have caught up with
    // everything written up to and including zero.
    private long written = 0;
    private long answered = 0;
    private long lastWriteAt = 0;
    private int lastWrites = 0;
    private int lostInARow = 0;
    /** Writes that were given up on. For a while their answers may still come. */
    private long givenUpOn = 0;
    private long givenUpUntil = 0;
    /** What went out since the toy last caught up, and every answer since, also one taken for an older write's. */
    private long batchWrites = 0;
    private long batchHeard = 0;
    /** One more answer than writes may still be on its way, until then. */
    private long looseUntil = 0;

    private boolean zeroing = false;
    private long zeroSince = 0;
    private long zeroLandsAt = 0;
    private int bursts = 0;
    /** Parts whose zero nobody has answered for yet, while they are asked one by one. */
    private Set<ToyPart> owed = null;
    private ToyPart asking = null;
    private long askWrites = 0;
    private long askCounted = 0;
    private long askedSince = 0;

    private Object retryTimer;
    private Object stepTimer;

    // The one command somebody is waiting to hear about.
    private ToyGuard.Heard waiting;
    private boolean waitingForZero = false;
    private final Set<ToyPart> waitingFor = EnumSet.noneOf(ToyPart.class);
    private boolean heardAnything = false;
    private long waitingLandsAt = 0;
    private Object waitTimer;

    ToyUnit(String name, List<ToyPart> moving, ToyGuard.Port port, ToyGuard.Clock clock, ToyGuard.Timers timers, ToyLimits limits, Room room) {
        this.name = name;
        this.all = Collections.unmodifiableList(new ArrayList<>(moving));
        List<ToyPart> own = new ArrayList<>();
        for (ToyPart part : moving) if (part.own()) own.add(part);
        this.parts = Collections.unmodifiableList(own);
        this.port = port;
        this.clock = clock;
        this.timers = timers;
        this.limits = limits;
        this.room = room;
    }

    // ── Playing ─────────────────────────────────────────────────────────

    /** Whether something may start on it now. */
    boolean ready() { return linked && stop != ToyGuard.Stop.SENDING && stop != ToyGuard.Stop.UNCONFIRMED; }

    /** Whether this part can do anything at all under her ceiling. */
    boolean reaches(ToyPart part) { return parts.contains(part) && part.ceiling(limits.level) > 0; }

    /**
     * Takes over on these parts, at the level each is at. With `alone` the rest
     * of the toy goes quiet, otherwise it goes on.
     */
    void start(List<ToyPart> chosen, boolean alone, ToyPlay next, long ms, double scale, ToyGuard.Heard heard) {
        settle(ToyGuard.Outcome.REPLACED);
        long now = clock.now();
        List<ToyPart> on = new ArrayList<>();
        for (ToyPart part : all) if (part.goesWith(chosen)) on.add(part);
        if (zeroing) {
            // The parts that don't play still owe an answer to their zero.
            if (owed != null) leaveOff(); else giveUp(now);
            endZeroing();
            lanes.clear();
            for (ToyPart part : all) {
                // Air is not let out of a pump that is about to start.
                if (!on.contains(part) && !(part == ToyPart.VENT && on.contains(ToyPart.PUMP))) lanes.put(part, new Lane(part));
            }
        } else if (alone) {
            for (Lane lane : lanes.values()) if (!on.contains(lane.part)) goQuiet(lane);
        }
        for (ToyPart part : on) {
            Lane lane = lanes.get(part);
            if (lane == null) lanes.put(part, lane = new Lane(part));
            lane.play = next;
            lane.since = now;
            lane.scale = scale;
            lane.from = lane.exact / scale;
            // Her own hand stops when it stops. A play goes down first.
            lane.fade = next.hand ? 0 : Math.min(ToyGuard.FADE_MS, ms / 4);
            lane.fadedTo = 1;
            lane.fadedAt = now - ToyGuard.FADE_BACK_MS;
            lane.unwritten = true;
            // The end is set before anything goes out: nothing runs without one.
            endAt(lane, now + ms);
        }
        if (heard != null) {
            waitingFor.addAll(on);
            await(heard, false, NEVER, ToyGuard.HEAR_MS);
        }
        if (stop == ToyGuard.Stop.CONFIRMED) begin();
        lostInARow = 0;
        timers.cancel(stepTimer);
        stepTimer = null;
        long rest = ToyGuard.STEP_MS - (now - lastWriteAt);
        if (rest > 0) stepTimer = timers.after(rest, this::step); else step();
    }

    /** What a companion plays may go on until `until`, but never longer than it was meant to be. */
    void renew(long until) {
        long now = clock.now();
        for (Lane lane : lanes.values()) {
            if (lane.play == null || lane.play.by == null) continue;
            long wants = lane.play.wantsMs();
            long end = wants == Long.MAX_VALUE ? until : Math.min(until, lane.since + wants);
            if (end <= lane.endsAt) continue;
            lane.fadedTo = fade(lane, now);
            lane.fadedAt = now;
            endAt(lane, end);
        }
    }

    void setLimits(ToyLimits next, long latest) {
        limits = next;
        for (Lane lane : new ArrayList<>(lanes.values())) {
            if (lane.play == null) continue;
            lane.scale = Math.min(lane.scale, ToyGuard.scaleFor(lane.play, next));
            endAt(lane, Math.min(lane.endsAt, latest));
        }
    }

    private void endAt(Lane lane, long at) {
        lane.endsAt = at;
        timers.cancel(lane.endTimer);
        lane.endTimer = timers.after(Math.max(0, at - clock.now()), () -> ended(lane));
    }

    private void ended(Lane lane) {
        lane.endTimer = null;
        lane.play = null;
        // With something else still playing only this part goes to nothing, right now.
        if (playing()) quietNow(lane); else sendZero();
        room.changed();
    }

    private boolean playing() {
        for (Lane lane : lanes.values()) if (lane.play != null) return true;
        return false;
    }

    /** To nothing with the next write. */
    private void goQuiet(Lane lane) {
        lane.play = null;
        timers.cancel(lane.endTimer);
        lane.endTimer = null;
        lane.exact = 0;
        lane.unwritten = true;
    }

    private void quietNow(Lane lane) {
        goQuiet(lane);
        write(lane, 0);
    }

    private void write(Lane lane, int step) {
        int writes = 0;
        try {
            writes = lane.play == null ? port.off(lane.part) : port.set(lane.part, step);
            if (step == 0 && lane.part == ToyPart.PUMP) writes += port.off(ToyPart.VENT);
        } catch (RuntimeException refused) {
            // Nothing was written, so nothing will be answered, and it is written again.
        }
        note(writes);
        lane.step = step;
        lane.steppedAt = clock.now();
        lane.unwritten = writes <= 0;
    }

    private void step() {
        stepTimer = null;
        if (!linked || zeroing || lanes.isEmpty()) return;
        long now = clock.now();
        if (answered < written) {
            if (now - lastWriteAt < ToyGuard.PATIENCE_MS) {
                stepTimer = timers.after(ToyGuard.STEP_MS, this::step);
                return;
            }
            if (batchHeard >= batchWrites) {
                // It answered as often as it was asked, so what was lost is an older one's answer, not this one's.
                looseUntil = now + ToyGuard.LATE_ANSWER_MS;
                answered = written;
                lostInARow = 0;
                for (Lane lane : lanes.values()) if (lane.play == null) lane.unwritten = true;
            } else {
                if (now >= givenUpUntil) givenUpOn = 0;
                givenUpOn += batchWrites - batchHeard;
                givenUpUntil = now + ToyGuard.LATE_ANSWER_MS;
                answered = written;
                for (Lane lane : lanes.values()) lane.unwritten = true;
                // Whoever waits hears about the next try, not about this one.
                if (!waitingForZero) waitingLandsAt = NEVER;
                if (++lostInARow >= ToyGuard.MOST_LOST) {
                    room.fellSilent(this);
                    return;
                }
            }
        }
        batchWrites = 0;
        batchHeard = 0;
        boolean wrote = false;
        for (Lane lane : new ArrayList<>(lanes.values())) {
            if (lane.play == null) {
                // Its zero has been answered, so there is nothing left to do on this part.
                if (lane.unwritten) { write(lane, 0); wrote = true; } else lanes.remove(lane.part);
                continue;
            }
            if (now >= lane.endsAt) continue; // its end is due this very moment
            double t = (now - lane.since + ToyGuard.STEP_MS) / 1000.0;
            lane.exact = Math.min(limits.level, Math.max(0, lane.play.at(t, lane.from) * lane.scale * fade(lane, now)));
            int next = lane.part.step(lane.exact, limits.level);
            if (lane.part == ToyPart.PUMP && next > lane.step && now - lane.steppedAt < PUMP_REST_MS && !lane.unwritten) continue;
            if (next == lane.step && !lane.unwritten) continue;
            write(lane, next);
            wrote = true;
            if (next > 0 && !lane.unwritten) waitingFor.remove(lane.part);
        }
        if (wrote) {
            if (waiting != null && !waitingForZero && waitingLandsAt == NEVER && waitingFor.isEmpty()) waitingLandsAt = written;
            room.changed();
        }
        stepTimer = timers.after(ToyGuard.STEP_MS, this::step);
    }

    /** From 1 down to 0 over the end of a play, and gently back up when its end moved. */
    private static double fade(Lane lane, long now) {
        double down = lane.fade <= 0 ? 1 : Math.max(0, Math.min(1, (lane.endsAt - now) / (double) lane.fade));
        return Math.min(down, Math.min(1, lane.fadedTo + (now - lane.fadedAt) / (double) ToyGuard.FADE_BACK_MS));
    }

    // ── Stopping ────────────────────────────────────────────────────────

    /** STOP. Zero goes out to every part until an answer comes back. */
    void stop(String reason, ToyGuard.Heard heard) {
        settle(ToyGuard.Outcome.STOPPED);
        stopReason = reason;
        if (!linked) {
            clearLanes();
            stop = ToyGuard.Stop.UNREACHABLE;
            if (heard != null) timers.after(0, () -> heard.heard(ToyGuard.Outcome.LOST));
            return;
        }
        stop = ToyGuard.Stop.SENDING;
        sendZero();
        if (heard != null) await(heard, true, NEVER, ToyGuard.GIVE_UP_HOPE_MS);
    }

    /** Off, with control left as it is. */
    void quiet(ToyGuard.Heard heard) {
        settle(ToyGuard.Outcome.REPLACED);
        if (!linked) {
            timers.after(0, () -> heard.heard(ToyGuard.Outcome.LOST));
            return;
        }
        if (stop == ToyGuard.Stop.CONFIRMED) begin();
        sendZero();
        await(heard, true, NEVER, ToyGuard.GIVE_UP_HOPE_MS);
    }

    /** Control opened, so what the last stop came to is old news. */
    void begin() {
        if (!ready()) return;
        stop = ToyGuard.Stop.NONE;
        stopReason = null;
    }

    private void sendZero() {
        clearLanes();
        timers.cancel(retryTimer);
        if (!zeroing) {
            zeroing = true;
            zeroSince = clock.now();
            zeroLandsAt = NEVER;
            if (zeroSince < looseUntil) {
                if (zeroSince >= givenUpUntil) givenUpOn = 0;
                givenUpOn++;
                givenUpUntil = Math.max(givenUpUntil, looseUntil);
            }
        } else if (owed != null) {
            leaveOff();
        }
        owed = null;
        asking = null;
        bursts = 0;
        burst();
        retryTimer = timers.after(ToyGuard.RETRY_FAST_MS, this::retryZero);
    }

    /**
     * Zero to every part at once. One part has stopped when the first zero is
     * answered. With several parts one of them could answer twice while another
     * says nothing, so there every single write has to be answered.
     */
    private void burst() {
        bursts++;
        boolean sent = true;
        for (ToyPart part : all) sent &= off(part) > 0;
        if (all.size() > 1) zeroLandsAt = sent ? written : NEVER;
        else if (zeroLandsAt == NEVER && lastWrites > 0) zeroLandsAt = written;
    }

    private int off(ToyPart part) {
        int writes = 0;
        try {
            writes = port.off(part);
        } catch (RuntimeException refused) {
            // The other parts still get theirs, and this one is asked again.
        }
        note(writes);
        return lastWrites;
    }

    private void retryZero() {
        retryTimer = null;
        if (!zeroing || !linked) return;
        boolean late = clock.now() - zeroSince >= ToyGuard.GIVE_UP_HOPE_MS;
        if (late && stop != ToyGuard.Stop.UNCONFIRMED) {
            boolean greeting = greeting();
            stop = ToyGuard.Stop.UNCONFIRMED;
            if (stopReason == null) stopReason = "no-answer";
            // An ordinary end that nobody answers is treated like a stop: the
            // toy may still be running, and that is not a time for new commands.
            if (!greeting) room.mayStillRun(this);
            room.changed();
            if (!zeroing) return;
        }
        if (all.size() == 1 || (owed == null && bursts < BURSTS)) {
            burst();
            retryTimer = timers.after(late ? ToyGuard.RETRY_SLOW_MS : ToyGuard.RETRY_FAST_MS, this::retryZero);
            return;
        }
        if (owed == null) {
            // Somebody doesn't answer. Asked one at a time it is clear who did.
            giveUp(clock.now());
            owed = EnumSet.copyOf(all);
            askNext();
        } else if (clock.now() - askedSince < ASK_MS) {
            ask();
        } else {
            leaveOff();
            askNext();
        }
        retryTimer = timers.after(late ? ToyGuard.RETRY_SLOW_MS : ToyGuard.PATIENCE_MS, this::retryZero);
    }

    private void askNext() {
        ToyPart next = null, first = null;
        for (ToyPart part : all) {
            if (!owed.contains(part)) continue;
            if (first == null) first = part;
            if (next == null && asking != null && part.compareTo(asking) > 0) next = part;
        }
        asking = next != null ? next : first;
        askWrites = 0;
        askCounted = 0;
        askedSince = clock.now();
        ask();
    }

    private void ask() {
        int writes = off(asking);
        askWrites += writes;
        answered = written - writes;
        zeroLandsAt = writes > 0 ? written : NEVER;
    }

    /** On to another part. Whatever this one didn't answer could still come, and may not pass for the next one's. */
    private void leaveOff() {
        long now = clock.now();
        if (now >= givenUpUntil) givenUpOn = 0;
        givenUpOn += Math.max(0, askWrites - askCounted);
        givenUpUntil = now + ToyGuard.LATE_ANSWER_MS;
        answered = written;
    }

    private void giveUp(long now) {
        if (now >= givenUpUntil) givenUpOn = 0;
        givenUpOn += written - answered;
        givenUpUntil = now + ToyGuard.LATE_ANSWER_MS;
        answered = written;
    }

    private void endZeroing() {
        zeroing = false;
        owed = null;
        asking = null;
        timers.cancel(retryTimer);
        retryTimer = null;
    }

    private void clearLanes() {
        for (Lane lane : lanes.values()) timers.cancel(lane.endTimer);
        lanes.clear();
        timers.cancel(stepTimer);
        stepTimer = null;
    }

    private void note(int writes) {
        lastWrites = Math.max(0, writes);
        batchWrites += lastWrites;
        written += lastWrites;
        lastWriteAt = clock.now();
    }

    // ── What the toy's side tells us ────────────────────────────────────

    /** The same toy was in the middle of something when it was last seen. */
    void wasLeftRunning() { mayBeRunningUnlinked = true; }

    /** Whatever it was doing before, it starts from zero. */
    void linked() {
        linked = true;
        boolean wasLeftRunning = mayBeRunningUnlinked;
        mayBeRunningUnlinked = false;
        written = 0;
        answered = 0;
        givenUpOn = 0;
        batchWrites = 0;
        batchHeard = 0;
        looseUntil = 0;
        stop = ToyGuard.Stop.SENDING;
        stopReason = wasLeftRunning ? "back" : "connected";
        sendZero();
    }

    /** True when it was in the middle of something. */
    boolean lost() {
        boolean wasPlaying = !lanes.isEmpty();
        // A zero nobody has answered for may never have arrived.
        boolean wasRunning = !greeting() && (level() > 0 || zeroing || (wasPlaying && (answered < written || (givenUpOn > 0 && clock.now() < givenUpUntil))));
        linked = false;
        settle(ToyGuard.Outcome.LOST);
        clearLanes();
        endZeroing();
        mayBeRunningUnlinked = wasRunning;
        stop = wasRunning ? ToyGuard.Stop.UNREACHABLE : ToyGuard.Stop.NONE;
        stopReason = wasRunning ? "lost" : null;
        return wasPlaying || wasRunning;
    }

    void answered() {
        batchHeard++;
        if (givenUpOn > 0 && clock.now() < givenUpUntil) {
            // Perhaps one that was given up on. If it wasn't, the next one counts.
            givenUpOn--;
            if (owed != null) ask();
            return;
        }
        givenUpOn = 0;
        if (answered < written) answered++;
        boolean caughtUp = answered >= written;
        if (caughtUp) {
            lostInARow = 0;
            if (!waitingForZero) heardAnything = true;
        }
        if (zeroing) {
            if (owed != null) askCounted++;
            if (answered >= zeroLandsAt && !stillOwed()) {
                endZeroing();
                // Zeros that went out while it was silent. They may not hold up the next one.
                if (answered < written) giveUp(clock.now());
                if (stop == ToyGuard.Stop.SENDING || stop == ToyGuard.Stop.UNCONFIRMED) stop = ToyGuard.Stop.CONFIRMED;
                if (waitingForZero) settle(ToyGuard.Outcome.LANDED);
            }
        }
        if (!waitingForZero && waiting != null && answered >= waitingLandsAt) settle(ToyGuard.Outcome.LANDED);
        room.changed();
    }

    /** One by one: this part has answered. True while another one hasn't. */
    private boolean stillOwed() {
        if (owed == null) return false;
        owed.remove(asking);
        if (owed.isEmpty()) return false;
        timers.cancel(retryTimer);
        leaveOff();
        askNext();
        retryTimer = timers.after(ToyGuard.PATIENCE_MS, this::retryZero);
        return true;
    }

    // ── Who waits to hear ───────────────────────────────────────────────

    private void await(ToyGuard.Heard heard, boolean forZero, long landsAt, long atMost) {
        waiting = heard;
        waitingForZero = forZero;
        waitingLandsAt = landsAt;
        heardAnything = false;
        // A play may begin with nothing for longer than this. That the toy answered at all is enough then.
        waitTimer = timers.after(atMost, () -> settle(heardAnything ? ToyGuard.Outcome.LANDED : ToyGuard.Outcome.SILENT));
    }

    private void settle(ToyGuard.Outcome outcome) {
        ToyGuard.Heard told = waiting;
        waiting = null;
        waitingFor.clear();
        timers.cancel(waitTimer);
        waitTimer = null;
        if (told != null) told.heard(outcome);
    }

    // ── Reading it ──────────────────────────────────────────────────────

    boolean isLinked() { return linked; }
    boolean mayBeRunningUnlinked() { return mayBeRunningUnlinked; }
    ToyGuard.Stop stopState() { return stop; }
    String stopReason() { return stopReason; }
    boolean confirmed() { return answered >= written; }
    /** Something plays, or its zero hasn't landed yet. */
    boolean busy() { return !lanes.isEmpty() || zeroing; }
    /** Only the zero every fresh connection starts with: nothing was running, so it is no news. */
    boolean greeting() { return "connected".equals(stopReason); }

    /** Out of 20, the strongest of its parts. */
    int level() {
        int top = 0;
        for (Lane lane : lanes.values()) top = Math.max(top, levelOf(lane));
        return top;
    }

    /** What each part is doing, for the page. It decides nothing. */
    static final class Doing {
        final ToyPart part;
        final int level;
        final ToyPlay play;
        final long since;
        final double from;
        final double scale;
        final long endsAt;

        Doing(ToyPart part, int level, ToyPlay play, long since, double from, double scale, long endsAt) {
            this.part = part;
            this.level = level;
            this.play = play;
            this.since = since;
            this.from = from;
            this.scale = scale;
            this.endsAt = endsAt;
        }
    }

    List<Doing> doing() {
        List<Doing> all = new ArrayList<>();
        for (Lane lane : lanes.values()) {
            if (lane.play != null && lane.part.own()) all.add(new Doing(lane.part, levelOf(lane), lane.play, lane.since, lane.from, lane.scale, lane.endsAt));
        }
        return all;
    }

    private static int levelOf(Lane lane) { return lane.part.level(lane.step); }
}
