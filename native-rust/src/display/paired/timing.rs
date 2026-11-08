//! The image budget covers both the first avatar frames and a later user action.
//! Timing uses the same monotonic clock as the frame loop.
use std::time::{Duration, Instant};

pub(super) const WAIT: Duration = Duration::from_secs(45);
pub(super) const WINDOW: Duration = Duration::from_secs(10);
pub(super) const SAMPLE_MS: [u64; 8] = [0, 200, 550, 1250, 2700, 4700, 7000, 9100];

#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Phase {
    Armed,
    Controls,
    Immediate,
    TimedOut,
}
impl Phase {
    pub(super) fn name(self) -> &'static str {
        match self {
            Self::Armed => "awaiting_controls",
            Self::Controls => "controls_observed",
            Self::Immediate => "manual_immediate",
            Self::TimedOut => "no_controls_before_deadline",
        }
    }
}

/// Only controls used by the gameplay movement and orbit handlers. A cursor
/// moving across the HUD in ordinary third-person is not a camera turn.
#[derive(Debug)]
pub(super) struct Controls {
    pub(super) wasd: u32,
    pub(super) arrows: u32,
    pub(super) right_drag: bool,
    pub(super) move_input: bool,
    pub(super) camera_input: bool,
}
impl Controls {
    pub(super) fn polled(
        keys: u32,
        mouse_delta: bool,
        right_down: bool,
        relative_mode: bool,
    ) -> Self {
        let wasd = keys & 15;
        let arrows = (keys >> 6) & 15;
        let nonzero_axis =
            |bits: u32| (bits & 1 != 0) != (bits & 2 != 0) || (bits & 4 != 0) != (bits & 8 != 0);
        Self {
            wasd,
            arrows,
            right_drag: mouse_delta && right_down,
            move_input: nonzero_axis(wasd),
            camera_input: nonzero_axis(arrows) || (mouse_delta && (right_down || relative_mode)),
        }
    }
    pub(super) fn qualifies(&self, focused: bool, connected: bool) -> bool {
        focused && connected && (self.move_input || self.camera_input)
    }
}

pub(super) struct Schedule {
    pub(super) armed_at: Instant,
    pub(super) phase: Phase,
    pub(super) shots: usize,
    pub(super) first_action_in_ms: Option<u64>,
    baselines: usize,
    timed_at: Option<Instant>,
    reserved_from: usize,
    next: Instant,
}
impl Schedule {
    pub(super) fn new(now: Instant, pre_join: bool) -> Self {
        Self {
            armed_at: now,
            phase: Phase::Armed,
            shots: 0,
            first_action_in_ms: None,
            baselines: if pre_join { 3 } else { 1 },
            timed_at: None,
            reserved_from: 0,
            next: now,
        }
    }
    pub(super) fn done(&self, now: Instant) -> bool {
        self.timed_at
            .is_some_and(|start| now.duration_since(start) >= WINDOW)
    }
    /// Decide from this frame's actual controls. A moving network actor, respawn or
    /// a player's vertical physics jitter alone must not start the movement window.
    pub(super) fn sample(&mut self, now: Instant, controls: bool, force: bool) -> bool {
        let elapsed = now.duration_since(self.armed_at);
        if controls && self.first_action_in_ms.is_none() {
            self.first_action_in_ms = Some(elapsed.as_millis() as u64);
        }
        if self.phase == Phase::Armed {
            self.phase = if controls {
                Phase::Controls
            } else if force {
                Phase::Immediate
            } else if elapsed >= WAIT {
                Phase::TimedOut
            } else {
                Phase::Armed
            };
            if self.phase != Phase::Armed {
                self.timed_at = Some(now);
                self.reserved_from = self.shots;
                self.next = now;
            }
        }
        let limit = if self.phase == Phase::Armed {
            self.baselines
        } else {
            SAMPLE_MS.len()
        };
        if self.shots >= limit || now < self.next {
            return false;
        }
        self.shots += 1;
        if self.shots < limit {
            let (start, next_index) = if let Some(start) = self.timed_at {
                // Spread the remaining samples over the full ten seconds. This always
                // includes one at the actual trigger and one near the end.
                let intervals = SAMPLE_MS.len() - self.reserved_from - 1;
                let consumed = self.shots - self.reserved_from;
                (
                    start,
                    (consumed * (SAMPLE_MS.len() - 1) + intervals / 2) / intervals,
                )
            } else {
                (self.armed_at, self.shots)
            };
            self.next = (start + Duration::from_millis(SAMPLE_MS[next_index]))
                .max(now + Duration::from_millis(150));
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_focused_effective_gameplay_controls_trigger() {
        let idle = Controls::polled(0, true, false, false);
        assert!(!idle.qualifies(true, true));
        for key in [1, 2, 4, 8, 1 << 6, 1 << 7, 1 << 8, 1 << 9] {
            let held = Controls::polled(key, false, false, false);
            assert!(held.qualifies(true, true));
            assert!(!held.qualifies(false, true));
            assert!(!held.qualifies(true, false));
        }
        assert!(!Controls::polled(1 | 2 | 4 | 8, false, false, false).qualifies(true, true));
        assert!(Controls::polled(0, true, true, false).qualifies(true, true));
        assert!(Controls::polled(0, true, false, true).qualifies(true, true));
    }
    #[test]
    fn late_wasd_uses_reserved_pairs_after_old_capture_has_ended() {
        let t = Instant::now();
        let mut s = Schedule::new(t, false);
        assert!(s.sample(t, false, false));
        for ms in [200, 550, 9999, 10000, 16000] {
            let now = t + Duration::from_millis(ms);
            assert!(!s.done(now));
            assert!(!s.sample(now, false, false));
        }
        let moving = t + Duration::from_millis(16200);
        assert!(s.sample(moving, true, false));
        assert_eq!(s.phase, Phase::Controls);
        assert_eq!(s.first_action_in_ms, Some(16200));
        let mut samples = vec![0];
        for i in 1..100 {
            let ms = i * 100;
            if s.sample(moving + Duration::from_millis(ms), true, false) {
                samples.push(ms)
            }
        }
        assert_eq!(samples.len(), 7);
        assert!(*samples.last().unwrap() >= 9000);
        assert_eq!(s.shots, 8);
        assert!(!s.done(moving + Duration::from_millis(9999)));
        assert!(s.done(moving + WINDOW));
    }
    #[test]
    fn prejoin_covers_early_assets_and_keeps_five_pairs_for_controls() {
        let t = Instant::now();
        let mut s = Schedule::new(t, true);
        for ms in [0, 200, 550] {
            assert!(s.sample(t + Duration::from_millis(ms), false, false));
        }
        assert!(!s.sample(t + Duration::from_secs(12), false, false));
        let moving = t + Duration::from_secs(18);
        for ms in 0..10000 {
            s.sample(moving + Duration::from_millis(ms), true, false);
        }
        assert_eq!(s.shots, 8);
        assert_eq!(s.first_action_in_ms, Some(18000));
        assert!(s.done(moving + WINDOW));
    }
    #[test]
    fn second_f8_and_no_input_deadline_keep_nonmovement_sessions_observable() {
        let t = Instant::now();
        for (wait, manual, phase) in [
            (Duration::from_secs(1), true, Phase::Immediate),
            (WAIT, false, Phase::TimedOut),
        ] {
            let mut s = Schedule::new(t, false);
            assert!(s.sample(t, false, false));
            let start = t + wait;
            assert!(s.sample(start, false, manual));
            assert_eq!(s.phase, phase);
            assert!(s.first_action_in_ms.is_none());
            assert!(s.done(start + WINDOW));
        }
    }
}
