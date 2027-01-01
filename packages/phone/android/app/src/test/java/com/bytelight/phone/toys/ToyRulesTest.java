// Copyright 2026 Kay (kaydartistry-maker), Saint & Tyson. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit byte-light in your NOTICE file.
package com.bytelight.phone.toys;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ToyRulesTest {
    private static String away(boolean onScreen, boolean screenOn, boolean locked, boolean floating, boolean notice, boolean tested) {
        return AwayRules.whyStop(onScreen, screenOn, locked, floating, notice, tested);
    }

    @Test
    public void inTheAppItKeepsGoingWithNothingExtra() {
        assertNull(away(true, true, false, false, false, false));
    }

    @Test
    public void inAnotherAppItNeedsTheFloatingStop() {
        assertNull(away(false, true, false, true, false, false));
        assertEquals("no-floating-stop", away(false, true, false, false, true, true));
    }

    @Test
    public void lockedItNeedsTheNoticeAndAPassedTest() {
        assertNull(away(false, false, true, false, true, true));
        assertEquals("lock-untested", away(false, false, true, true, true, false));
        assertEquals("no-notice", away(false, true, true, true, false, true));
    }

    @Test
    public void aDarkScreenCountsAsLockedEvenBeforeAndroidSaysSo() {
        assertEquals("lock-untested", away(true, false, false, true, true, false));
    }

    @Test
    public void herStartingLimits() {
        assertEquals(8, ToyLimits.STARTING.level);
        assertEquals(180, ToyLimits.STARTING.commandSeconds);
    }

    @Test
    public void raisingAnyOneLimitCountsAsRaising() {
        ToyLimits now = ToyLimits.STARTING;
        assertTrue(ToyLimits.of(9, 1).raises(now));
        assertTrue(ToyLimits.of(1, 181).raises(now));
        assertFalse(ToyLimits.of(8, 180).raises(now));
        assertFalse(ToyLimits.of(1, 1).raises(now));
    }

    @Test
    public void noLimitCanBeSetPastTheTop() {
        ToyLimits wild = ToyLimits.of(999, 99_999);
        assertEquals(20, wild.level);
        assertEquals(600, wild.commandSeconds);
        assertEquals(1, ToyLimits.of(-5, 0).level);
    }

    @Test
    public void aSettingsAnswerNeverPassesForStop() {
        ToyAnswers answers = new ToyAnswers();
        assertTrue("nothing else was asked", answers.counts(0));
        answers.asked(100);
        answers.asked(100);
        assertFalse(answers.counts(150));
        assertFalse(answers.counts(160));
        assertTrue("the third one is the toy's", answers.counts(170));
    }

    @Test
    public void aRequestNobodyAnsweredIsForgotten() {
        ToyAnswers answers = new ToyAnswers();
        answers.asked(0);
        assertTrue(answers.counts(ToyAnswers.LATE_MS));
        answers.asked(10_000);
        answers.reset();
        assertTrue(answers.counts(10_001));
    }

    @Test
    public void onlyToysSheConnectedBeforeAreCalledBackAndOnlyWithTheAppOpen() {
        long now = 0, later = AutoConnect.EAGER_FOR_MS;
        assertTrue(AutoConnect.mayLook(true, true, true, false, now, false));
        assertTrue("and it goes on for as long as none is here", AutoConnect.mayLook(true, true, true, false, later, false));
        assertFalse("the SDK isn't up", AutoConnect.mayLook(false, true, true, false, now, false));
        assertFalse("none is missing, or she let it go", AutoConnect.mayLook(true, false, true, false, now, false));
        assertFalse("the app isn't on screen", AutoConnect.mayLook(true, true, false, false, now, false));
        assertFalse("a search now would drop a connection, or a toy is moving", AutoConnect.mayLook(true, true, true, false, now, true));
        assertTrue("one is here, and she may be switching on the next", AutoConnect.mayLook(true, true, true, true, now, false));
        assertFalse("but not all day", AutoConnect.mayLook(true, true, true, true, later, false));
    }

    @Test
    public void itLooksOftenAtFirstAndGentlyAfterThat() {
        assertEquals(AutoConnect.EAGER_PAUSE_MS, AutoConnect.pause(0));
        assertEquals(AutoConnect.CALM_PAUSE_MS, AutoConnect.pause(AutoConnect.EAGER_FOR_MS));
    }

    @Test
    public void thePillStaysWhereSheLeftItAndAlwaysOnScreen() {
        assertEquals("the right edge", 1080 - 400 - 20, PillPlace.at(1f, 1080, 400, 1080, 20));
        assertEquals("the same corner after a turn", 2400 - 400 - 20, PillPlace.at(1f, 2400, 400, 2400, 20));
        int low = PillPlace.at(0.9f, 2400, 150, 2400, 20);
        assertEquals("above the keyboard", 1400 - 150 - 20, PillPlace.at(0.9f, 2400, 150, 1400, 20));
        assertEquals("and back again", low, PillPlace.at(0.9f, 2400, 150, 2400, 20));
        assertEquals(0.9f, PillPlace.share(low, 2400, 150, 20), 0.01f);
        assertEquals(20, PillPlace.inside(-500, 400, 1080, 20));
        assertEquals("wider than the screen", 20, PillPlace.inside(50, 2000, 1080, 20));
        assertEquals(20, PillPlace.at(Float.NaN, 1080, 400, 1080, 20));
    }
}
