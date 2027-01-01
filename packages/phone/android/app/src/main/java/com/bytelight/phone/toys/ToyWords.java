// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

/** The few words Android itself shows. The rest are on the Toys page. */
final class ToyWords {
    private ToyWords() {}

    /** On the pill inside the app. */
    static String pill(ToyGuard guard) {
        switch (guard.stopState()) {
            case SENDING: return "Stopping…";
            case UNCONFIRMED: return "No answer. Switch it off by hand.";
            case UNREACHABLE:
                if (!guard.mayBeRunningUnlinked()) return "Not connected";
                return String.join(" and ", guard.outOfReach()) + " out of reach.\nSwitch it off by hand.";
            default:
                ToyPlay play = guard.play();
                if (play != null) return play.by == null ? "You, playing" : play.by + (play.title == null ? " is playing" : "\n" + play.title);
                ToyGuard.Grant grant = guard.grant();
                return grant == null || grant.name == null ? "In your hands" : grant.name + " has control";
        }
    }

    /** On the lock screen, where anyone may read it. */
    static String notice(ToyGuard guard, boolean testing) {
        if (testing) return "Lock your phone, then press STOP here";
        switch (guard.stopState()) {
            case SENDING: return "Stopping…";
            case UNCONFIRMED: return "No answer. Switch it off by hand.";
            case UNREACHABLE: return "Out of reach. Switch it off by hand.";
            default: return "Active";
        }
    }

    /** "Lush, Nora and Edge 2", for Android's own prompt. */
    static String list(java.util.List<String> names) {
        int last = names.size() - 1;
        return last < 1 ? String.join("", names) : String.join(", ", names.subList(0, last)) + " and " + names.get(last);
    }

    /** A name no other toy of hers has, so a companion can say which one he means. */
    static String own(String name, java.util.Collection<String> taken) {
        String base = name == null || name.trim().isEmpty() ? "Toy" : name.trim();
        String own = base;
        for (int n = 2; taken.contains(own); n++) own = base + " (" + n + ")";
        return own;
    }
}
