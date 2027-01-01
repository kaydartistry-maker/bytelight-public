// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

/** The owner's ceilings. Kept on the phone, and only ever changed there. */
final class ToyLimits {
    static final int TOP_LEVEL = 20;
    static final int TOP_COMMAND_SECONDS = 600;

    static final ToyLimits STARTING = new ToyLimits(8, 180);

    /** Strongest vibration, 1 to 20. */
    final int level;
    /** Longest a companion may keep going without a new message from her, and the longest one command of her own may run. */
    final int commandSeconds;

    private ToyLimits(int level, int commandSeconds) {
        this.level = level;
        this.commandSeconds = commandSeconds;
    }

    static ToyLimits of(int level, int commandSeconds) {
        return new ToyLimits(
            between(level, TOP_LEVEL),
            between(commandSeconds, TOP_COMMAND_SECONDS)
        );
    }

    /** True when any one ceiling goes up. That needs the owner's tap on an Android prompt. */
    boolean raises(ToyLimits current) {
        return level > current.level
            || commandSeconds > current.commandSeconds;
    }

    private static int between(int value, int top) {
        return Math.max(1, Math.min(top, value));
    }
}
