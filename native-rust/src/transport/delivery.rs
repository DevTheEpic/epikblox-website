//! The socket owns this queue. Rendering never locks it. Adjacent snapshots may
//! share a delivery, but reliable events, revisions and topology changes keep their order.
use super::JoinFailure;
use anyhow::{Result, anyhow, ensure};
use crossbeam_channel::{SendTimeoutError, Sender};
use serde_json::Value;
use std::{
    collections::{HashMap, VecDeque},
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

const MAX_PARTS: usize = 30_000;
const MAX_PENDING: usize = 512;
const MAX_BYTES: usize = 16 * 1024 * 1024;
const SLOW: &str = "Too many reliable game updates to play this session. Rejoin to reconnect.";
type Event = Result<Value, JoinFailure>;

struct Packet {
    value: Value,
    // None marks a reliable packet or a snapshot shape we do not recognize.
    parts: Option<HashMap<u64, usize>>,
}
impl Packet {
    fn new(value: Value) -> Self {
        let parts = (value["type"] == "world" && value["epoch"].is_u64())
            .then(|| {
                let parts = value["parts"].as_array()?;
                if parts.len() > MAX_PARTS {
                    return None;
                }
                let mut index = HashMap::with_capacity(parts.len());
                for (i, part) in parts.iter().enumerate() {
                    if index.insert(part["id"].as_u64()?, i).is_some() {
                        return None;
                    }
                }
                Some(index)
            })
            .flatten();
        Self { value, parts }
    }
    fn can_merge(&self, next: &Self) -> bool {
        let (Some(previous), Some(incoming)) = (&self.parts, &next.parts) else {
            return false;
        };
        if self.value["epoch"] != next.value["epoch"] {
            return false;
        }
        if let (Some(a), Some(b)) = (
            self.value["players"].as_array(),
            next.value["players"].as_array(),
        ) {
            // Never skip a spawn, a correction revision, or the first/last state of a player.
            if a.len() != b.len()
                || a.iter().zip(b).any(|(a, b)| {
                    a["id"] != b["id"]
                        || a["revision"] != b["revision"]
                        || a["dead"] != b["dead"]
                        || a["accountPaused"] != b["accountPaused"]
                })
            {
                return false;
            }
        }
        let mut distinct = previous.len();
        for (id, &i) in incoming {
            let part = &next.value["parts"][i];
            let Some(&j) = previous.get(id) else {
                distinct += 1;
                continue;
            };
            let old = &self.value["parts"][j];
            if old["gone"].as_bool().unwrap_or(false) != part["gone"].as_bool().unwrap_or(false) {
                return false;
            }
            // Position/orientation samples can advance to their newest values. A second
            // distinct value for an appearance property or slot definition is a barrier.
            for (key, value) in part.as_object().expect("indexed part") {
                if !matches!(key.as_str(), "id" | "p" | "q" | "gone")
                    && old.get(key).is_some_and(|prior| prior != value)
                {
                    return false;
                }
                if key == "definition" && old.get(key).is_none() {
                    return false;
                }
            }
        }
        distinct <= MAX_PARTS
    }
    fn merge(&mut self, next: Self) {
        let index = self.parts.as_mut().expect("mergeable previous packet");
        let mut fields = match next.value {
            Value::Object(v) => v,
            _ => unreachable!(),
        };
        let Some(Value::Array(new_parts)) = fields.remove("parts") else {
            unreachable!()
        };
        let all = self.value["parts"].as_array_mut().expect("mergeable world");
        for part in new_parts {
            let id = part["id"].as_u64().expect("indexed part");
            if let Some(&at) = index.get(&id) {
                let Value::Object(changes) = part else {
                    unreachable!()
                };
                all[at]
                    .as_object_mut()
                    .expect("indexed part")
                    .extend(changes);
            } else {
                index.insert(id, all.len());
                all.push(part);
            }
        }
        // Optional snapshots (e.g. projectiles on alternate ticks) are replaced
        // only when supplied. Player lists and acknowledgement positions stay paired.
        self.value
            .as_object_mut()
            .expect("mergeable world")
            .extend(fields);
    }
}

pub(super) struct Delivery {
    sender: Sender<Event>,
    queue: VecDeque<Packet>,
    byte_ceiling: usize,
}
impl Delivery {
    pub(super) fn new(sender: Sender<Event>) -> Self {
        Self {
            sender,
            queue: VecDeque::new(),
            byte_ceiling: 0,
        }
    }
    pub(super) fn accept(&mut self, value: Value, wire_bytes: usize) -> Result<()> {
        if value["type"] == "world" {
            crate::diagnostics::world_packet();
        }
        if self.queue.is_empty() && self.sender.is_empty() {
            self.sender
                .try_send(Ok(value))
                .map_err(|_| anyhow!("Game session closed."))?;
            return Ok(());
        }
        if self.byte_ceiling.saturating_add(wire_bytes) > MAX_BYTES {
            // Input lengths over-count replaced snapshots. Recount only near the bound;
            // reserve space before modifying earlier, already-accepted reliable events.
            self.byte_ceiling = 0;
            for packet in &self.queue {
                self.byte_ceiling += serde_json::to_vec(&packet.value)?.len();
            }
            ensure!(
                self.byte_ceiling.saturating_add(wire_bytes) <= MAX_BYTES,
                SLOW
            );
        }
        let next = Packet::new(value);
        if let Some(tail) = self.queue.back_mut().filter(|tail| tail.can_merge(&next)) {
            tail.merge(next);
        } else {
            ensure!(self.queue.len() < MAX_PENDING, SLOW);
            self.queue.push_back(next);
        }
        self.byte_ceiling += wire_bytes;
        self.flush()
    }
    pub(super) fn flush(&mut self) -> Result<()> {
        while !self.queue.is_empty() && !self.sender.is_full() {
            // Keep a trailing world on this worker while the render side has an unread
            // packet. New worlds can update it until the consumer is caught up.
            if self.queue.len() == 1 && self.queue[0].parts.is_some() && !self.sender.is_empty() {
                break;
            }
            let entry = self.queue.pop_front().expect("pending packet");
            self.sender
                .try_send(Ok(entry.value))
                .map_err(|_| anyhow!("Game session closed."))?;
        }
        if self.queue.is_empty() {
            self.byte_ceiling = 0;
        }
        Ok(())
    }
    pub(super) fn finish(&mut self, failure: JoinFailure, stop: &AtomicBool) {
        // The socket has already closed. Deliver accepted messages before the error.
        // Leaving a room promptly releases this worker even when the client is paused.
        for mut event in self
            .queue
            .drain(..)
            .map(|p| Ok(p.value))
            .chain(std::iter::once(Err(failure)))
        {
            loop {
                if stop.load(Ordering::Relaxed) {
                    return;
                }
                match self.sender.send_timeout(event, Duration::from_millis(50)) {
                    Ok(()) => break,
                    Err(SendTimeoutError::Disconnected(_)) => return,
                    Err(SendTimeoutError::Timeout(unsent)) => event = unsent,
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crossbeam_channel::{Receiver, bounded};
    use serde_json::json;

    fn world(epoch: u64, parts: Value) -> Value {
        json!({"type":"world","epoch":epoch,"parts":parts,"players":[{"id":"p","revision":4,"ack":2}]})
    }
    fn add(queue: &mut Delivery, packet: Value) {
        let len = packet.to_string().len();
        queue.accept(packet, len).unwrap();
    }
    fn drain(queue: &mut Delivery, rx: &Receiver<Event>) -> Vec<Value> {
        let mut received = Vec::new();
        loop {
            queue.flush().unwrap();
            match rx.try_recv() {
                Ok(v) => received.push(v.unwrap()),
                Err(_) => break,
            }
        }
        received
    }
    #[test]
    fn thousands_of_snapshots_keep_sparse_part_deltas_and_latest_ack_behind_welcome() {
        let (tx, rx) = bounded(1);
        let mut queue = Delivery::new(tx);
        let welcome =
            json!({"type":"welcome","world":{"parts":[{"id":10,"definition":{"shape":1}}]}});
        add(&mut queue, welcome.clone());
        let mut first = world(4, json!([{"id":10,"color":"red"}]));
        first["projectiles"] = json!([{"id":5}]);
        add(&mut queue, first);
        for n in 0..1600 {
            let mut tick = world(4, json!([{"id":3,"p":[n,0,0]},{"id":10,"q":[0,0,0,1]}]));
            tick["players"][0]["ack"] = json!(n);
            add(&mut queue, tick);
        }
        assert_eq!(queue.queue.len(), 1);
        let got = drain(&mut queue, &rx);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0], welcome);
        assert_eq!(
            got[1]["parts"],
            json!([{"id":10,"color":"red","q":[0,0,0,1]},{"id":3,"p":[1599,0,0]}])
        );
        assert_eq!(got[1]["projectiles"], json!([{"id":5}]));
        assert_eq!(got[1]["players"][0]["ack"], 1599);
    }
    #[test]
    fn reliable_events_epochs_slot_reuse_and_corrections_are_ordered() {
        let (tx, rx) = bounded(1);
        let mut queue = Delivery::new(tx);
        let mut revised = world(2, json!([]));
        revised["players"][0]["revision"] = json!(5);
        let packets = vec![
            json!({"type":"welcome"}),
            world(1, json!([{"id":10,"definition":{"shape":0},"p":[1,2,3]}])),
            world(1, json!([{"id":10,"gone":true}])),
            world(1, json!([{"id":10,"gone":false,"definition":{"shape":3}}])),
            json!({"type":"chat","text":"joined"}),
            world(1, json!([{"id":10,"color":"red"}])),
            world(1, json!([{"id":10,"color":"blue"}])),
            json!({"type":"build","revision":12}),
            world(1, json!([])),
            world(2, json!([])),
            revised,
            json!({"type":"leave","id":"p"}),
        ];
        for message in &packets {
            add(&mut queue, message.clone());
        }
        assert_eq!(drain(&mut queue, &rx), packets);
    }
    #[test]
    fn reliable_overflow_is_explicit_and_a_cancelled_worker_never_waits_for_the_ui() {
        let (tx, rx) = bounded(1);
        let mut queue = Delivery::new(tx);
        let msg = json!({"type":"chat","text":"hello"});
        add(&mut queue, msg.clone());
        for _ in 0..MAX_PENDING {
            add(&mut queue, msg.clone());
        }
        assert_eq!(queue.accept(msg, 30).unwrap_err().to_string(), SLOW);
        assert_eq!(queue.queue.len(), MAX_PENDING);
        let stop = AtomicBool::new(true);
        queue.finish(
            JoinFailure {
                message: "done".into(),
                retryable: false,
            },
            &stop,
        );
        assert_eq!(rx.len(), 1);
    }
    #[test]
    fn byte_budget_rejects_before_changing_a_reliable_message() {
        let (tx, rx) = bounded(1);
        let mut queue = Delivery::new(tx);
        add(&mut queue, json!({"type":"welcome"}));
        let chat = json!({"type":"chat","text":"preserved"});
        add(&mut queue, chat.clone());
        assert_eq!(
            queue
                .accept(world(1, json!([])), MAX_BYTES)
                .unwrap_err()
                .to_string(),
            SLOW
        );
        assert_eq!(drain(&mut queue, &rx)[1..], [chat]);
    }
}
