// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import java.util.Locale;

/**
 * What a toy can do, one motor or movement each. The owner's ceiling is out of
 * 20 and counts for every part. A part with fewer steps gets the step that is
 * not above it, so 8 of 20 is step 1 of the pump's 3.
 */
enum ToyPart {
    VIBRATE(20),
    /** A second and a third vibrator do what the first one does. They are told, asked and stopped by themselves. */
    VIBRATE2(20), VIBRATE3(20),
    THRUST(20), ROTATE(20), OSCILLATE(20), FINGER(20), PUMP(3),
    /** Lets the pump's air out. It only goes with stopping. */
    VENT(1);

    /** Whether it is something to choose. The others go along with one that is. */
    boolean own() { return this != VIBRATE2 && this != VIBRATE3 && this != VENT; }

    /** Whether it plays what these play. */
    boolean goesWith(java.util.Collection<ToyPart> on) {
        return on.contains(this) || ((this == VIBRATE2 || this == VIBRATE3) && on.contains(VIBRATE));
    }

    /** The strongest step it knows. */
    final int steps;

    ToyPart(int steps) { this.steps = steps; }

    String word() { return name().toLowerCase(Locale.ROOT); }

    /** Null when there is no such part. */
    static ToyPart of(String word) {
        for (ToyPart part : values()) if (part.own() && part.word().equals(word)) return part;
        return null;
    }

    /** The highest step under a ceiling out of 20. 0 when even the first one is above it. */
    int ceiling(int level) { return level * steps / ToyLimits.TOP_LEVEL; }

    /** The step for a level out of 20. Anything meant to be felt is one, where the ceiling allows one. */
    int step(double level, int ceiling) {
        if (level < 0.05) return 0;
        long step = steps == ToyLimits.TOP_LEVEL ? Math.round(level) : (long) Math.floor(level * steps / ToyLimits.TOP_LEVEL + 1e-9);
        return (int) Math.max(0, Math.min(ceiling(ceiling), Math.max(1, step)));
    }

    /** A step as a level out of 20, for the page and the pill. */
    int level(int step) { return steps == ToyLimits.TOP_LEVEL ? step : (int) Math.round(step * (double) ToyLimits.TOP_LEVEL / steps); }
}
