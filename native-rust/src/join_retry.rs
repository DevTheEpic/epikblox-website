//! Retry policy shared by fresh ticket requests and game transport recovery.
use std::time::{Duration, Instant};

unsafe extern "C" {
    fn ep_join_next_retry_ms(attempts: *mut u32, connected_ms: u64) -> u32;
    fn ep_join_transient_close(code: u32) -> i32;
}

pub(crate) fn transient_close(code: u16) -> bool {
    unsafe { ep_join_transient_close(u32::from(code)) != 0 }
}

#[derive(Default)]
pub struct JoinRetry {
    pub attempts: u32,
    due: Option<Instant>,
}

impl JoinRetry {
    pub fn schedule(&mut self, now: Instant, connected_for: Duration) -> Option<Duration> {
        let stable_ms = u64::try_from(connected_for.as_millis()).unwrap_or(u64::MAX);
        let millis = unsafe { ep_join_next_retry_ms(&mut self.attempts, stable_ms) };
        if millis == 0 {
            return None;
        }
        let delay = Duration::from_millis(u64::from(millis));
        self.due = Some(now + delay);
        Some(delay)
    }

    pub fn take_due(&mut self, now: Instant) -> bool {
        if self.due.is_some_and(|due| now >= due) {
            self.due = None;
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unstable_connections_exhaust_one_budget_and_stable_connections_reset_it() {
        let mut retry = JoinRetry::default();
        let mut now = Instant::now();
        for seconds in [1, 2, 4, 8, 15] {
            let delay = Duration::from_secs(seconds);
            assert_eq!(retry.schedule(now, Duration::from_secs(10)), Some(delay));
            assert!(!retry.take_due(now));
            now += delay;
            assert!(retry.take_due(now));
            assert!(!retry.take_due(now));
        }
        assert_eq!(retry.schedule(now, Duration::ZERO), None);
        assert_eq!(
            retry.schedule(now, Duration::from_secs(30)),
            Some(Duration::from_secs(1))
        );
    }
    #[test]
    fn explicit_server_denials_and_intentional_closes_never_schedule_reentry() {
        for code in [1000, 1008, 1013, 4001, 4002, 4003, 4004] {
            assert!(!transient_close(code));
        }
        for code in [0, 1006, 1012, 4005] {
            assert!(transient_close(code));
        }
    }
}
