// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

/**
 * Whether the toy may keep going once the app is not what she is looking at.
 * The answer is yes only while a STOP she can really reach is there.
 */
final class AwayRules {
    private AwayRules() {}

    /** Null to keep going, or why the toy has to stop. */
    static String whyStop(
        boolean appOnScreen,
        boolean screenOn,
        boolean locked,
        boolean floatingStop,
        boolean noticeAllowed,
        boolean lockTestPassed
    ) {
        if (!screenOn || locked) {
            if (!noticeAllowed) return "no-notice";
            return lockTestPassed ? null : "lock-untested";
        }
        if (appOnScreen) return null;
        return floatingStop ? null : "no-floating-stop";
    }
}
