// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

/**
 * When the app looks for the owner's own toys by itself, and how often. It only
 * ever connects: control stays off until she gives it.
 */
final class AutoConnect {
    /** Just opened, or the toy just went: she is probably about to switch it on. */
    static final long EAGER_FOR_MS = 3 * 60_000L;
    static final long EAGER_PAUSE_MS = 3_000;
    /** After that, gently: a search costs battery, and the app may be open all day. */
    static final long CALM_PAUSE_MS = 20_000;

    private AutoConnect() {}

    /**
     * @param missing one of hers isn't here, and she didn't let it go herself
     * @param othersHere at least one is connected. Then the rest is only looked for while she is getting ready.
     * @param busy a search or a connection is going on, or a toy is moving
     */
    static boolean mayLook(boolean started, boolean missing, boolean appOnScreen, boolean othersHere, long sinceEager, boolean busy) {
        return started && missing && appOnScreen && !busy && (!othersHere || sinceEager < EAGER_FOR_MS);
    }

    /** From the end of one search to the start of the next. */
    static long pause(long sinceEager) {
        return sinceEager < EAGER_FOR_MS ? EAGER_PAUSE_MS : CALM_PAUSE_MS;
    }
}
