use anyhow::{Result, ensure};
use serde::Deserialize;
use serde_json::Value;

#[derive(Default)]
pub struct PlaceUi {
    lines: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Instruction<'a> {
    event: &'a str,
    op: &'a str,
    #[serde(borrow)]
    text: std::borrow::Cow<'a, str>,
}

impl PlaceUi {
    // Only these bounded local display instructions cross the server/client boundary.
    pub fn on_local_player_added(instructions: &Value, name: &str) -> Result<Self> {
        if instructions.is_null() {
            return Ok(Self::default());
        }
        let steps = instructions
            .as_array()
            .ok_or_else(|| anyhow::anyhow!("Invalid place UI script list."))?;
        ensure!(
            steps.len() <= 64,
            "The place exceeds the client script limit."
        );
        let mut lines = Vec::with_capacity(steps.len());
        for step in steps {
            let instruction: Instruction = Instruction::deserialize(step)
                .map_err(|_| anyhow::anyhow!("Invalid place UI instruction."))?;
            ensure!(
                instruction.event == "LocalPlayerAdded" && instruction.op == "show",
                "Unsupported place UI instruction."
            );
            ensure!(
                !instruction.text.is_empty()
                    && instruction.text.encode_utf16().count() <= 160
                    && !instruction.text.bytes().any(|c| c < 32 || c == 127),
                "Invalid place UI text."
            );
            let shown: String = instruction
                .text
                .replace("{player}", name)
                .chars()
                .take(256)
                .collect();
            lines.push(shown);
        }
        Ok(Self { lines })
    }

    pub fn lines(&self) -> &[String] {
        &self.lines
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn runs_only_local_display_instructions() {
        let step = json!({"event":"LocalPlayerAdded", "op":"show", "text":"Hello, {player}!"});
        let a = PlaceUi::on_local_player_added(&json!([step]), "Bustus").unwrap();
        let b = PlaceUi::on_local_player_added(&json!([step]), "Guest").unwrap();
        assert_eq!(a.lines(), ["Hello, Bustus!"]);
        assert_eq!(b.lines(), ["Hello, Guest!"]);
        for bad in [
            json!([{"event":"PlayerAdded","op":"show","text":"x"}]),
            json!([{"event":"LocalPlayerAdded","op":"fetch","text":"x"}]),
            json!([{"event":"LocalPlayerAdded","op":"show","text":"x","source":"secret"}]),
            json!(vec![step; 65]),
        ] {
            assert!(PlaceUi::on_local_player_added(&bad, "Bustus").is_err());
        }
    }
}
