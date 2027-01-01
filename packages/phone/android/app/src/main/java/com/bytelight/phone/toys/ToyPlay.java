// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * A play: phases that move, one after another, over and over if asked. It only
 * answers "how strong at this moment". Limits, end times and STOP are
 * ToyGuard's, and it asks here again for every single write.
 *
 * The page draws the same curve ahead of the toy (packages/shared/src/toy-play.ts).
 * Both files hold the same sums, and both are tested against the same numbers.
 */
final class ToyPlay {
    enum Move { HOLD, GLIDE, WAVE, PULSE, FLUTTER }

    static final int MOST_PHASES = 24;
    static final int MOST_REPEATS = 100;
    static final double SHORTEST_PHASE = 0.5;
    static final double LONGEST_PHASE = 600;
    /** Shorter than this and the steps to the toy could no longer draw it. */
    static final double SHORTEST_BEAT = 0.8;
    static final double LONGEST_BEAT = 60;
    /** How long a phase takes to come over from wherever the one before it was. */
    private static final double LEAD = 1.2;
    private static final double HAND_LEAD = 0.25;
    private static final double FLICKER = 0.4;

    static final class Phase {
        final Move move;
        final double seconds;
        final double from;
        final double to;
        final double beat;
        private final double lead;

        private Phase(Move move, double seconds, double from, double to, double beat, double lead) {
            this.move = move;
            this.seconds = seconds;
            this.from = from;
            this.to = to;
            this.beat = beat;
            this.lead = Math.min(lead, seconds / 3);
        }

        /** Null when it makes no sense. */
        static Phase of(String move, double seconds, double from, double to, double beat) {
            Move known;
            try {
                known = Move.valueOf(String.valueOf(move).toUpperCase(java.util.Locale.ROOT));
            } catch (IllegalArgumentException unknown) {
                return null;
            }
            if (!inside(seconds, SHORTEST_PHASE, LONGEST_PHASE)) return null;
            if (!inside(from, 0, ToyLimits.TOP_LEVEL) || !inside(to, 0, ToyLimits.TOP_LEVEL)) return null;
            if ((known == Move.WAVE || known == Move.PULSE) && !inside(beat, SHORTEST_BEAT, LONGEST_BEAT)) return null;
            return new Phase(known, seconds, from, to, beat, LEAD);
        }

        private double shape(double t, double came) {
            switch (move) {
                case GLIDE: return came + (to - came) * smooth(t / seconds);
                case WAVE: return from + (to - from) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t / beat));
                case PULSE: {
                    double at = (t / beat) % 1;
                    double up = at < 0.2 ? smooth(at / 0.2) : at < 0.5 ? 1 : at < 0.7 ? 1 - smooth((at - 0.5) / 0.2) : 0;
                    return from + (to - from) * up;
                }
                case FLUTTER: {
                    double at = t / FLICKER;
                    int n = (int) Math.floor(at);
                    double a = flicker(n), b = flicker(n + 1);
                    return from + (to - from) * (a + (b - a) * smooth(at - n));
                }
                default: return to;
            }
        }

        /** Where it is after t seconds, having come from another level. */
        double at(double t, double came) {
            if (move == Move.GLIDE) return shape(t, came);
            double there = shape(t, came);
            return t >= lead ? there : came + (there - came) * smooth(t / lead);
        }

        double end() { return shape(seconds, to); }

        double top() { return move == Move.HOLD || move == Move.GLIDE ? to : Math.max(from, to); }
    }

    /** Who and what, for the pill and the page. Never decides anything. */
    final String title;
    final String by;
    final List<Phase> phases;
    /** 0 goes on until something ends it. */
    final int repeat;
    /** The owner's finger on the page: no way down of its own, it ends when she lets go. */
    final boolean hand;
    private final double lap;

    private ToyPlay(List<Phase> phases, int repeat, String title, String by, boolean hand) {
        this.phases = Collections.unmodifiableList(new ArrayList<>(phases));
        this.repeat = repeat;
        this.title = title;
        this.by = by;
        this.hand = hand;
        double sum = 0;
        for (Phase phase : phases) sum += phase.seconds;
        this.lap = sum;
    }

    /** Null when it makes no sense. */
    static ToyPlay of(List<Phase> phases, int repeat, String title, String by) {
        if (phases == null || phases.isEmpty() || phases.size() > MOST_PHASES) return null;
        for (Phase phase : phases) if (phase == null) return null;
        if (repeat < 0 || repeat > MOST_REPEATS) return null;
        return new ToyPlay(phases, repeat, title, by, false);
    }

    /** One level for a while, or null. The owner's own hand is followed more closely than a companion's play. */
    static ToyPlay steady(int level, long ms, String by) {
        if (level < 1 || level > ToyLimits.TOP_LEVEL || ms < 1) return null;
        Phase phase = new Phase(Move.HOLD, ms / 1000.0, level, level, 0, by == null ? HAND_LEAD : LEAD);
        return new ToyPlay(Collections.singletonList(phase), 1, null, by, by == null);
    }

    /** How long it wants to go on, in ms. */
    long wantsMs() { return repeat == 0 ? Long.MAX_VALUE : Math.round(lap * repeat * 1000); }

    double top() {
        double top = 0;
        for (Phase phase : phases) top = Math.max(top, phase.top());
        return top;
    }

    /** The level after t seconds, having started from another level. Not yet cut to any limit. */
    double at(double t, double came) {
        double round = Math.floor(t / lap);
        double left = t - round * lap;
        double before = round > 0 ? phases.get(phases.size() - 1).end() : came;
        for (Phase phase : phases) {
            if (left < phase.seconds) return phase.at(left, before);
            left -= phase.seconds;
            before = phase.end();
        }
        return before;
    }

    private static double smooth(double x) {
        double at = Math.max(0, Math.min(1, x));
        return at * at * (3 - 2 * at);
    }

    /** Looks like chance, and is the same every time, so the page can draw it. */
    private static double flicker(int n) {
        int x = n * 374761393 + 668265263;
        x = (x ^ (x >>> 13)) * 1274126177;
        return ((x ^ (x >>> 16)) & 1023) / 1023.0;
    }

    private static boolean inside(double n, double low, double top) { return n >= low && n <= top; }
}
