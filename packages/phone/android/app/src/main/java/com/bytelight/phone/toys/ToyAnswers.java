// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

/**
 * Which "command landed" calls belong to vibrate and zero. The SDK only names
 * the toy, not the command, and may say the same for a battery or settings
 * request. Taking one of those for STOP's answer would say "stopped" too early,
 * so as many answers as there were requests are let go by. If one too many is
 * let go, STOP is only sent once more.
 */
final class ToyAnswers {
    static final long LATE_MS = 3_000;

    private int others = 0;
    private long until = 0;

    /** A battery or settings request went out. */
    void asked(long now) {
        if (now >= until) others = 0;
        others++;
        until = now + LATE_MS;
    }

    /** Something landed. True when it counts for vibrate or zero. */
    boolean counts(long now) {
        if (others == 0 || now >= until) { others = 0; return true; }
        others--;
        return false;
    }

    void reset() { others = 0; until = 0; }
}
