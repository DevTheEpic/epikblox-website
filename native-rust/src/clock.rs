// Copyright 2026 The Rook Contributors. Apache-2.0.
// Adapted for Epikblox's native frame loop; bounded gaps and pause handling added.
#[derive(Default)]
pub struct FrameClock {
    refresh: Option<f64>,
    carry: f64,
}

impl FrameClock {
    pub fn set_refresh(&mut self, hz: Option<f64>) {
        let refresh = hz
            .filter(|hz| hz.is_finite() && *hz > 0.0)
            .map(|hz| 1.0 / hz);
        if refresh != self.refresh {
            self.refresh = refresh;
            self.reset();
        }
    }
    pub fn reset(&mut self) {
        self.carry = 0.0;
    }
    pub fn step(&mut self, measured: f64) -> f64 {
        if !measured.is_finite() || measured <= 0.0 {
            return 0.0;
        }
        if measured > 0.1 {
            self.reset();
            return 0.1;
        }
        let Some(refresh) = self.refresh else {
            return measured;
        };
        let due = measured + self.carry;
        let refreshes = (due / refresh).round().max(1.0);
        let carry = due - refreshes * refresh;
        if carry < -2.0 * refresh {
            self.reset();
            return measured;
        }
        self.carry = carry;
        (refreshes * refresh).min(0.1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_clock_and_refresh_carry() {
        let mut c = FrameClock::default();
        c.set_refresh(Some(60.0));
        let frames = [0.0167, 0.025, 0.008, 0.0167, 0.0167];
        let steps: Vec<_> = frames
            .into_iter()
            .map(|dt| (c.step(dt) * 60.0).round())
            .collect();
        assert_eq!(steps, [1.0, 2.0, 1.0, 1.0, 1.0]);
        assert_eq!(c.step(90.0), 0.1);
        assert_eq!(c.step(f64::NAN), 0.0);
        c.set_refresh(None);
        assert_eq!(c.step(0.003), 0.003);
    }
}
