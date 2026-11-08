use crate::{
    input::{InputFrame, InputState},
    map::Map,
    physics::{Physics, STEP},
    world::{CombatVisuals, PartMotion, Pose, Projectile},
    protocol::{Player, VERSION},
    service::{PreparedGame, Transport},
};
use anyhow::{Result, anyhow, ensure};
use glam::{Quat, Vec3};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap, VecDeque},
    sync::Arc,
    time::{Duration, Instant},
};

#[derive(Clone)]
struct Sample {
    at: Instant,
    p: Vec3,
    q: Quat,
}
struct Remote {
    player: Player,
    samples: VecDeque<Sample>,
}

#[derive(Clone, Debug)]
pub struct ChatLine {
    pub name: String,
    pub text: String,
    pub at: Instant,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PartUpdate {
    pub id: usize,
    #[serde(default)]
    pub p: Option<[f32; 3]>,
    #[serde(default)]
    pub q: Option<[f32; 4]>,
    #[serde(default)]
    pub gone: bool,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
    #[serde(skip)]
    motion: Option<PartMotion>,
}

pub struct GameSession {
    pub physics: Physics,
    pub name: String,
    pub game: String,
    pub tools: Vec<u32>,
    pub id: Option<String>,
    pub status: String,
    pub failure: Option<String>,
    pub(crate) retry_after_disconnect: Option<Duration>,
    welcomed_at: Option<Instant>,
    pub joined: bool,
    pub offline: bool,
    pub input: InputState,
    pub chat: VecDeque<ChatLine>,
    pub part_updates: BTreeMap<usize, PartUpdate>,
    pub world_reset: bool,
    pub render_rebuild: bool,
    build_revision: u64,
    pub projectiles: BTreeMap<u64, Projectile>,
    pub visuals: CombatVisuals,
    pub effects: Vec<Value>,
    pub dropped: Vec<Value>,
    pub hint: String,
    pub place_ui: crate::place_ui::PlaceUi,
    pub clock_hour: f32,
    pub my_player: Option<Player>,
    players: HashMap<String, Remote>,
    transport: Option<Transport>,
    revision: u64,
    sequence: u64,
    equip_sequence: u64,
    predicted_equipment: Option<(u64, u32)>,
    epoch: Option<u64>,
    history: BTreeMap<u64, Vec3>,
    outgoing: Vec<InputFrame>,
    accumulator: f32,
    last_packet: Instant,
    last_send: Instant,
}

impl GameSession {
    pub fn new(prepared: PreparedGame) -> Result<Self> {
        let revision = prepared
            .build
            .as_ref()
            .and_then(|v| v["revision"].as_u64())
            .unwrap_or(0);
        let mut session = Self::base(prepared.map, prepared.game, prepared.name, prepared.tools)?;
        session.build_revision = revision;
        session.transport = Some(prepared.transport);
        Ok(session)
    }
    fn base(map: Arc<Map>, game: String, name: String, tools: Vec<u32>) -> Result<Self> {
        let physics = Physics::new(map)?;
        let now = Instant::now();
        Ok(Self {
            physics,
            game,
            name,
            tools,
            id: None,
            status: "Joining the game…".into(),
            failure: None,
            retry_after_disconnect: None,
            welcomed_at: None,
            joined: false,
            offline: false,
            input: InputState::default(),
            chat: VecDeque::new(),
            part_updates: BTreeMap::new(),
            world_reset: false,
            render_rebuild: false,
            build_revision: 0,
            projectiles: BTreeMap::new(),
            visuals: CombatVisuals::default(),
            effects: vec![],
            dropped: vec![],
            hint: String::new(),
            place_ui: Default::default(),
            clock_hour: 14.0,
            my_player: None,
            players: HashMap::new(),
            transport: None,
            revision: 0,
            sequence: 0,
            equip_sequence: 0,
            predicted_equipment: None,
            epoch: None,
            history: BTreeMap::new(),
            outgoing: vec![],
            accumulator: 0.0,
            last_packet: now,
            last_send: now,
        })
    }
    /// The editor's scene has no network transport, spawned player, or active simulation.
    pub fn draft(map: Arc<Map>, name: String) -> Result<Self> {
        Self::base(map, "studio".into(), name, vec![])
    }
    pub fn offline(map: Arc<Map>, name: String) -> Result<Self> {
        let game = map.game_id.clone();
        let p = map.spawn().to_array();
        let mut session = Self::base(map, game.clone(), name, vec![1, 2, 3, 4])?;
        session.offline = true;
        session.receive(json!({"type":"welcome","version":VERSION,"gameId":game,"id":"offline","world":{"epoch":1,"parts":[]},
            "players":[{"id":"offline","name":"Offline test","p":p,"q":[0,0,0,1],"health":100,"maxHealth":100,"state":"Idle"}]}), Instant::now())?;
        session.status = "Offline physics test".into();
        Ok(session)
    }
    pub fn connected(&self) -> bool {
        self.joined && self.failure.is_none()
    }
    pub fn fail(&mut self, message: String) {
        self.transport.take();
        self.retry_after_disconnect = None;
        self.input.clear();
        self.outgoing.clear();
        self.failure = Some(message);
        self.joined = false;
    }
    fn transient_disconnect(&mut self, message: String, now: Instant) {
        self.fail(message);
        self.retry_after_disconnect = Some(self.welcomed_at.map_or(Duration::ZERO, |at| now.saturating_duration_since(at)));
    }
    pub fn poll(&mut self, now: Instant) {
        // A burst of snapshots must leave time for input and drawing. Keep
        // ordered deltas queued, rather than draining a large backlog at once.
        let started = Instant::now();
        for _ in 0..8 {
            let Some(event) = self
                .transport
                .as_ref()
                .and_then(|t| t.incoming.try_recv().ok())
            else {
                break;
            };
            match event {
                Ok(value) => {
                    if let Err(error) = self.receive_inner(value, now) {
                        self.fail(error.to_string());
                        break;
                    }
                }
                Err(error) => {
                    if error.retryable {
                        self.transient_disconnect(error.message, now);
                    } else {
                        self.fail(error.message);
                    }
                    break;
                }
            }
            if started.elapsed() >= Duration::from_millis(4) {
                break;
            }
        }
        self.visuals.expire(now);
        self.projectiles.retain(|_, shot| now.saturating_duration_since(shot.received_at).as_secs_f32() <= 8.);
        // Collision-changing packets share one query update. Chat, audio and
        // identical snapshots leave the collision tree untouched.
        self.physics.refresh();
        if !self.offline
            && now.duration_since(self.last_packet)
                > Duration::from_secs(if self.joined { 30 } else { 65 })
            && self.failure.is_none()
        {
            self.transient_disconnect("The game server stopped responding.".into(), now);
        }
        while self
            .chat
            .front()
            .is_some_and(|line| now.duration_since(line.at) > Duration::from_secs(180))
        {
            self.chat.pop_front();
        }
    }
    pub fn receive(&mut self, value: Value, now: Instant) -> Result<()> {
        let result = self.receive_inner(value, now);
        self.physics.refresh();
        result
    }
    fn receive_inner(&mut self, value: Value, now: Instant) -> Result<()> {
        self.last_packet = now;
        match value.get("type").and_then(Value::as_str).unwrap_or("") {
            "build" if self.game.starts_with("build:") => {
                let revision = value["revision"]
                    .as_u64()
                    .ok_or_else(|| anyhow!("Missing Build revision."))?;
                if revision > self.build_revision {
                    let mut map =
                        crate::service::map_from_build_reusing(&value["world"], &self.physics.map)?;
                    map.game_id = self.game.clone();
                    let position = self.physics.position();
                    let yaw = self.physics.actor.yaw;
                    let mut physics = self.physics.rebuild(Arc::new(map))?;
                    physics.place(position, Quat::from_rotation_y(yaw));
                    for player in self.players.values() {
                        physics.proxy(
                            &player.player.id,
                            player.player.p,
                            player.player.q,
                            player.player.dead,
                        );
                    }
                    self.physics = physics;
                    self.build_revision = revision;
                    self.render_rebuild = true;
                    self.part_updates.clear();
                    self.history.clear();
                    self.outgoing.clear();
                    self.accumulator = 0.;
                    self.input.clear();
                    self.epoch = None;
                    if let Some(name) = value["name"].as_str() {
                        self.name = name.chars().take(60).collect();
                    }
                }
            }
            "welcome" => {
                ensure!(
                    !self.joined && value["version"] == VERSION && value["gameId"] == self.game,
                    "The game server returned an incompatible session."
                );
                let id = value["id"]
                    .as_str()
                    .ok_or_else(|| anyhow!("Missing player identity."))?
                    .to_owned();
                let players = value["players"]
                    .as_array()
                    .ok_or_else(|| anyhow!("Missing game players."))?;
                ensure!(
                    players.len() <= 64 && players.iter().any(|p| p["id"] == id),
                    "The game server returned invalid players."
                );
                self.id = Some(id);
                self.joined = true;
                self.welcomed_at = Some(now);
                self.status = "Connected".into();
                self.apply_world(&value["world"], true, now)?;
                for player in players {
                    self.apply_player(serde_json::from_value(player.clone())?, now, true)?;
                }
                let local = self.my_player.as_ref().ok_or_else(|| anyhow!("Missing local character."))?;
                self.place_ui = crate::place_ui::PlaceUi::on_local_player_added(&value["clientScripts"], &local.name)?;
            }
            "queued" => {
                self.status = format!(
                    "Server full · queue position {}",
                    value["position"].as_u64().unwrap_or(1)
                )
            }
            "world" if self.joined => {
                self.apply_world(&value, false, now)?;
                if let Some(players) = value["players"].as_array() {
                    ensure!(players.len() <= 64, "Too many game players.");
                    let mut seen = std::collections::HashSet::new();
                    for player in players {
                        let p: Player = serde_json::from_value(player.clone())?;
                        seen.insert(p.id.clone());
                        self.apply_player(p, now, false)?;
                    }
                    let removed: Vec<_> = self
                        .players
                        .keys()
                        .filter(|id| !seen.contains(*id))
                        .cloned()
                        .collect();
                    for id in removed {
                        self.players.remove(&id);
                        self.physics.remove_proxy(&id);
                    }
                }
            }
            "join" if self.joined => {
                self.apply_player(serde_json::from_value(value["player"].clone())?, now, true)?
            }
            "leave" => {
                if let Some(id) = value["id"].as_str() {
                    self.players.remove(id);
                    self.physics.remove_proxy(id);
                }
            }
            "chat" | "safechat" => {
                let text = if value["type"] == "safechat" {
                    value["phrase"].as_str().and_then(crate::safe_chat::text)
                } else {
                    value.get("text").or_else(|| value.get("message")).and_then(Value::as_str)
                };
                let Some(text) = text.filter(|s| !s.is_empty()) else { return Ok(()); };
                let name = value
                    .get("name")
                    .or(value.get("username"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if text.len() <= 4096 && name.len() <= 128 {
                    self.chat.push_back(ChatLine {
                        name: name.into(),
                        text: text.into(),
                        at: now,
                    });
                }
                while self.chat.len() > 200 {
                    self.chat.pop_front();
                }
            }
            "combat" | "sound" => {
                if value["type"] == "combat" && value["op"] == "launch" &&
                    self.id.is_some() && value["id"].as_str()==self.id.as_deref() {
                    if let Some(vy)=value["vy"].as_f64().filter(|v|v.is_finite() && *v>0. && *v<=250.) {
                        self.physics.launch_up(vy as f32);
                    }
                }
                if value["type"] == "combat" { self.visuals.apply(&mut self.projectiles, &value, now); }
                if value["type"] == "sound" && self.id.as_deref() == value["id"].as_str() {
                    return Ok(());
                }
                if self.effects.len() < 64 {
                    self.effects.push(value);
                }
            }
            "chat-error" | "error" => {
                self.status = value
                    .get("message")
                    .or(value.get("error"))
                    .and_then(Value::as_str)
                    .unwrap_or("The action was rejected.")
                    .chars()
                    .take(256)
                    .collect()
            }
            _ => {}
        }
        Ok(())
    }
    fn apply_world(&mut self, value: &Value, initial: bool, now: Instant) -> Result<()> {
        if value.is_null() {
            return Ok(());
        }
        let epoch = value["epoch"].as_u64();
        if initial || epoch.is_some() && epoch != self.epoch {
            self.physics.reset_parts()?;
            self.world_reset = true;
            self.projectiles.clear();
            self.visuals = CombatVisuals::default();
            self.dropped.clear();
            self.part_updates.clear();
        }
        self.epoch = epoch.or(self.epoch);
        self.clock_hour = value["clockHour"]
            .as_f64()
            .filter(|n| n.is_finite())
            .unwrap_or(self.clock_hour as f64) as f32;
        if let Some(hint) = value["hint"].as_str() {
            self.hint = hint.chars().take(1024).collect();
        }
        if let Some(parts) = value["parts"].as_array() {
            ensure!(parts.len() <= 30000, "Invalid world update.");
            for value in parts {
                let mut part: PartUpdate = serde_json::from_value(value.clone())?;
                // The server recycles bounded slots for moving hazards and built parts.
                let mut replaced = false;
                if self.physics.is_runtime_part(part.id) {
                    if let Some(definition) = part.extra.get("definition") {
                        if self.part_updates.get(&part.id).and_then(|u| u.extra.get("definition")) != Some(definition) {
                            self.physics.define_part(part.id, serde_json::from_value(definition.clone())?)?;
                            self.part_updates.remove(&part.id);
                            replaced = true;
                        }
                    }
                }
                if part.id >= self.physics.map.parts.len()
                    || part.p.is_some_and(|v| !v.into_iter().all(f32::is_finite))
                    || part.q.is_some_and(|v| {
                        let length = Quat::from_array(v).length_squared();
                        !length.is_finite() || length <= 1e-8
                    })
                {
                    continue;
                }
                self.physics.part_update(part.id, part.p, part.q, part.gone);
                let base = &self.physics.map.parts[part.id];
                let old_pose = self.visual_part_pose(part.id, now).unwrap_or((base.p, base.q));
                let mut restart = part.p.is_some() || part.q.is_some();
                if let Some(mut previous) = self.part_updates.remove(&part.id) {
                    part.p = part.p.or(previous.p);
                    part.q = part.q.or(previous.q);
                    restart = part.p != previous.p || part.q != previous.q;
                    part.motion = previous.motion;
                    previous.extra.append(&mut part.extra);
                    part.extra = previous.extra;
                }
                if !initial && !replaced && restart && !part.gone {
                    part.motion = Some(PartMotion { from: old_pose, at: now });
                }
                self.part_updates.insert(part.id, part);
            }
        }
        if let Some(projectiles) = value["projectiles"].as_array() {
            ensure!(projectiles.len() <= 4096, "Invalid projectiles.");
            self.projectiles.clear();
            for value in projectiles {
                if let Some(shot) = Projectile::read(value, now) {
                    self.projectiles.insert(shot.id, shot);
                }
            }
        }
        if let Some(dropped) = value["dropped"].as_array() {
            self.dropped = dropped.iter().take(256).cloned().collect();
        }
        Ok(())
    }
    pub fn visual_part_pose(&self, id: usize, now: Instant) -> Option<Pose> {
        let part = self.physics.map.parts.get(id)?;
        let update = self.part_updates.get(&id)?;
        let target = (update.p.unwrap_or(part.p), update.q.unwrap_or(part.q));
        Some(update.motion.map_or(target, |motion| motion.sample(target, now)))
    }

    fn apply_player(&mut self, player: Player, now: Instant, force: bool) -> Result<()> {
        player.validate()?;
        if Some(player.id.as_str()) != self.id.as_deref() {
            ensure!(
                self.players.len() < 64 || self.players.contains_key(&player.id),
                "Too many remote players."
            );
            let remote = self
                .players
                .entry(player.id.clone())
                .or_insert_with(|| Remote {
                    player: player.clone(),
                    samples: VecDeque::new(),
                });
            remote.samples.push_back(Sample {
                at: now,
                p: Vec3::from(player.p),
                q: Quat::from_array(player.q).normalize(),
            });
            while remote.samples.len() > 12 {
                remote.samples.pop_front();
            }
            self.physics
                .proxy(&player.id, player.p, player.q, player.dead);
            remote.player = player;
            return Ok(());
        }
        let a = &mut self.physics.actor;
        a.fly = player.fly;
        a.launch = player.l.into();
        if force || player.revision != self.revision {
            self.physics
                .place(player.p.into(), Quat::from_array(player.q).normalize());
            self.physics.actor.vy = player.v[1];
            self.physics.actor.fly = player.fly;
            self.physics.actor.launch = player.l.into();
            self.history.clear();
            self.outgoing.clear();
            self.revision = player.revision;
            self.accumulator = 0.0;
            self.input.clear();
        } else if let Some(predicted) = self.history.get(&player.ack).copied() {
            let desired = Vec3::from(player.ack_position.unwrap_or(player.p));
            let delta = desired - predicted;
            if delta.length() > 0.03 {
                let correction = self.physics.correct(delta.clamp_length_max(0.75));
                for p in self.history.values_mut() {
                    *p += correction;
                }
            }
            self.history.retain(|n, _| *n > player.ack);
        }
        self.physics.dead(player.dead);
        if self.predicted_equipment.is_some_and(|(n, _)| {
            player
                .extra
                .get("equipSeq")
                .and_then(Value::as_u64)
                .unwrap_or(0)
                >= n
        }) {
            self.predicted_equipment = None;
        }
        self.my_player = Some(player);
        Ok(())
    }
    pub fn advance(&mut self, dt: f32, camera_yaw: f32, face_camera: bool, now: Instant) {
        if !self.connected() {
            self.accumulator = 0.0;
            return;
        }
        self.accumulator += dt.clamp(0.0, 0.1);
        let paused = self
            .my_player
            .as_ref()
            .is_some_and(|p| p.dead || p.account_paused);
        if paused {
            self.input.clear();
        }
        while self.accumulator + 1e-7 >= STEP {
            self.accumulator = (self.accumulator - STEP).max(0.0);
            self.sequence += 1;
            let input = self.input.frame(self.sequence, camera_yaw, face_camera);
            let before = self.physics.position();
            self.physics.step(input);
            crate::diagnostics::sim_tick(self.physics.position().distance_squared(before) > 1e-8);
            for name in &self.physics.events {
                if self.effects.len() < 64 && matches!(*name, "jump" | "fall") {
                    self.effects.push(json!({"type":"sound","id":self.id,"name":name,"p":self.physics.position().to_array()}));
                }
            }
            if !self.offline {
                self.history.insert(input.n, self.physics.position());
                self.outgoing.push(input);
                if self.history.len() > 1024 {
                    self.transient_disconnect("Movement acknowledgements stopped.".into(), now);
                    return;
                }
            } else if self.physics.position().y < -100.0 {
                self.physics.place(self.physics.map.spawn(), Quat::IDENTITY);
            }
        }
        if !self.outgoing.is_empty()
            && now.duration_since(self.last_send) >= Duration::from_millis(45)
        {
            let frames: Vec<_> = self.outgoing.drain(..self.outgoing.len().min(32)).collect();
            if let Some(t) = &self.transport {
                if let Err(e) =
                    t.send(json!({"type":"input","revision":self.revision,"frames":frames}))
                {
                    self.fail(e.to_string());
                    return;
                }
            }
            self.last_send = now;
        }
    }
    pub fn render_players(&mut self, now: Instant) -> Vec<Player> {
        let mut result = Vec::with_capacity(self.players.len() + 1);
        if let Some(mut player) = self.my_player.clone() {
            player.p = self.physics.position().to_array();
            player.q = Quat::from_rotation_y(self.physics.actor.yaw).to_array();
            player.speed = self.physics.actor.speed;
            player.state = self.physics.actor.state.into();
            player.in_water = self.physics.actor.in_water;
            player.swimming = self.physics.actor.swimming;
            player.equipped = self.equipped();
            result.push(player);
        }
        let target = now.checked_sub(Duration::from_millis(80)).unwrap_or(now);
        for remote in self.players.values_mut() {
            while remote.samples.len() > 2 && remote.samples[1].at <= target {
                remote.samples.pop_front();
            }
            let mut player = remote.player.clone();
            if let Some(a) = remote.samples.front() {
                let b = remote.samples.get(1).unwrap_or(a);
                let span = b.at.duration_since(a.at).as_secs_f32();
                let t = if span > 0.0 {
                    target.saturating_duration_since(a.at).as_secs_f32() / span
                } else {
                    1.0
                };
                player.p = a.p.lerp(b.p, t.clamp(0.0, 1.0)).to_array();
                player.q = a.q.slerp(b.q, t.clamp(0.0, 1.0)).to_array();
            }
            result.push(player);
        }
        result
    }
    pub fn equipped(&self) -> u32 {
        self.predicted_equipment
            .map(|(_, slot)| slot)
            .unwrap_or_else(|| self.my_player.as_ref().map(|p| p.equipped).unwrap_or(0))
    }
    pub fn player_position(&self, id: &str) -> Option<Vec3> {
        if self.id.as_deref() == Some(id) {
            Some(self.physics.position())
        } else {
            self.players.get(id).map(|p| Vec3::from(p.player.p))
        }
    }
    pub fn equip(&mut self, slot: u32) -> Result<()> {
        if self.offline {
            if let Some(p) = &mut self.my_player {
                p.equipped = slot;
            }
            return Ok(());
        }
        self.equip_sequence += 1;
        self.action(
            json!({"type":"tool","op":"equip","slot":slot,"equipSeq":self.equip_sequence}),
        )?;
        self.predicted_equipment = Some((self.equip_sequence, slot));
        Ok(())
    }
    pub fn action(&mut self, value: Value) -> Result<()> {
        ensure!(
            self.connected() && !self.my_player.as_ref().is_some_and(|p| p.account_paused),
            "The game is not connected."
        );
        if let Some(t) = &self.transport {
            t.send(value)?;
        }
        Ok(())
    }
    pub fn send_safe_chat(&mut self, id: &str) -> Result<()> {
        let label = crate::safe_chat::text(id).ok_or_else(|| anyhow!("Unknown Safe Chat phrase."))?;
        if self.offline { return self.send_chat(label); }
        self.action(json!({"type":"safechat","phrase":id}))
    }
    pub fn send_chat(&mut self, text: &str) -> Result<()> {
        ensure!(
            !text.trim().is_empty() && text.encode_utf16().count() <= 160,
            "Chat messages must be between 1 and 160 characters."
        );
        if self.offline {
            self.chat.push_back(ChatLine {
                name: "Offline test".into(),
                text: text.into(),
                at: Instant::now(),
            });
            return Ok(());
        }
        self.action(json!({"type":"chat","text":text}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn network_backlogs_leave_time_for_movement_and_chatter_does_not_rebuild_collision() {
        let map = Arc::new(Map::read(br#"{"gameId":"crossroads","parts":[{"p":[0,-1,0],"s":[200,2,200]}],"spawns":[[0,0.04,0]]}"#).unwrap());
        let mut game = GameSession::offline(map, "Backlog check".into()).unwrap();
        let (transport, events, _messages) = crate::transport::Transport::test_channels();
        game.transport = Some(transport);
        game.offline = false;
        for n in 0..128 {
            events
                .send(Ok(
                    json!({"type":"chat","name":"Remote","text":n.to_string()}),
                ))
                .unwrap();
        }
        let before = game.physics.query_refresh_count();
        let now = Instant::now();
        game.poll(now);
        let queued = game.transport.as_ref().unwrap().incoming.len();
        assert!(
            (120..128).contains(&queued),
            "The frame drained its entire network backlog."
        );
        assert_eq!(game.physics.query_refresh_count(), before);
        game.input.sample(crate::input::W, false, true, false);
        for n in 1..=32 {
            let at = now + Duration::from_secs_f32(n as f32 * STEP);
            game.poll(at);
            game.advance(STEP, 0.0, false, at);
        }
        assert!(
            game.physics.position().z < -7.0,
            "A network backlog prevented local movement."
        );
        while !game.transport.as_ref().unwrap().incoming.is_empty() {
            game.poll(now + Duration::from_secs(1));
        }
        assert_eq!(game.chat.len(), 128);
        assert_eq!(game.chat.back().unwrap().text, "127");
    }
    #[test]
    fn queued_world_deltas_keep_their_order_and_share_a_collision_refresh() {
        let map = Arc::new(Map::read(br#"{"gameId":"crossroads","parts":[{"p":[0,-1,0],"s":[200,2,200]},{"p":[20,4,0],"s":[2,8,2]}],"spawns":[[0,0.04,0]]}"#).unwrap());
        let mut game = GameSession::offline(map, "World backlog check".into()).unwrap();
        let (transport, events, _messages) = crate::transport::Transport::test_channels();
        game.transport = Some(transport);
        for n in 0..64 {
            events.send(Ok(json!({"type":"world","epoch":1,"parts":[{"id":1,"p":[20+n,4,0],"q":[0,0,0,1]}]}))).unwrap();
        }
        let before = game.physics.query_refresh_count();
        game.poll(Instant::now());
        assert!(game.physics.query_refresh_count() - before <= 1);
        assert!(game.transport.as_ref().unwrap().incoming.len() >= 56);
        while !game.transport.as_ref().unwrap().incoming.is_empty() {
            game.poll(Instant::now());
        }
        assert_eq!(game.part_updates[&1].p, Some([83., 4., 0.]));
        assert!(
            game.physics
                .camera(Vec3::new(80., 4., 0.), Vec3::new(90., 4., 0.))
                .x
                < 83.
        );
        let stable = game.physics.query_refresh_count();
        game.receive(
            json!({"type":"world","epoch":1,"parts":[{"id":1,"p":[83,4,0],"q":[0,0,0,1]}]}),
            Instant::now(),
        )
        .unwrap();
        assert_eq!(game.physics.query_refresh_count(), stable);
        game.receive(
            json!({"type":"world","epoch":1,"parts":[{"id":1,"p":[0,4,0],"q":[0,0,0,0]}]}),
            Instant::now(),
        )
        .unwrap();
        assert_eq!(game.part_updates[&1].p, Some([83., 4., 0.]));
        assert_eq!(game.physics.query_refresh_count(), stable);
    }
    #[test]
    fn build_updates_replace_collision_and_ignore_older_revisions() {
        let map = Arc::new(
            Map::read(br#"{"parts":[{"p":[0,-1,0],"s":[200,2,200]}],"spawns":[[0,0.04,0]]}"#)
                .unwrap(),
        );
        let mut session = GameSession::offline(map, "Build check".into()).unwrap();
        session.game = "build:12345678-1234-1234-1234-123456789012".into();
        let world = json!({"version":1,"spawn":[0,0.04,0],"parts":[{"id":"baseplate","p":[0,-1,0],"s":[200,2,200]},{"id":"wall","p":[0,5,8],"s":[10,10,1]}]});
        session
            .receive(
                json!({"type":"build","revision":2,"name":"Shared Map","world":world}),
                Instant::now(),
            )
            .unwrap();
        assert!(session.render_rebuild);
        assert_eq!(session.physics.map.parts.len(), 2);
        assert!(
            session
                .physics
                .camera(Vec3::new(0., 5., 0.), Vec3::new(0., 5., 20.))
                .z
                < 8.
        );
        session
            .receive(
                json!({"type":"build","revision":1,"world":{}}),
                Instant::now(),
            )
            .unwrap();
        assert_eq!(session.physics.map.parts.len(), 2);
    }
    #[test]
    fn live_part_changes_are_bounded_and_reset_with_the_epoch() {
        let map=Arc::new(Map::read(br#"{"gameId":"crossroads","parts":[{"p":[0,-1,0],"s":[200,2,200]}],"spawns":[[0,0.04,0]]}"#).unwrap());
        let mut game = GameSession::offline(map, "Offline test".into()).unwrap();
        let now = Instant::now();
        game.receive(json!({"type":"world","epoch":1,"parts":[{"id":1,"definition":{"p":[0,5,8],"s":[10,10,1]},"p":[0,5,8],"q":[0,0,0,1]}]}),now).unwrap();
        assert_eq!(game.physics.map.parts.len(), 2);
        assert!(
            game.physics
                .camera(Vec3::new(0., 5., 0.), Vec3::new(0., 5., 20.))
                .z
                < 8.
        );
        for n in 0..1000 {
            game.receive(json!({"type":"world","epoch":1,"parts":[{"id":1,"color":if n%2==0{"#ff0000"}else{"#00ff00"}}]}),now).unwrap();
        }
        assert_eq!(game.part_updates.len(), 1);
        assert_eq!(game.part_updates[&1].p, Some([0., 5., 8.]));
        game.receive(json!({"type":"world","epoch":2,"parts":[]}), now)
            .unwrap();
        assert_eq!(game.physics.map.parts.len(), 1);
        assert!(game.part_updates.is_empty());
        assert_eq!(
            game.physics
                .camera(Vec3::new(0., 5., 0.), Vec3::new(0., 5., 20.))
                .z,
            20.
        );
    }
    #[test]
    fn dynamic_definitions_reuse_slots_and_visual_poses_keep_paint() {
        let map = Arc::new(Map::read(br#"{"gameId":"teapots-of-doom","parts":[{"p":[0,-1,0],"s":[50,2,50]}],"spawns":[[0,0.04,0]]}"#).unwrap());
        let mut game = GameSession::offline(map,"Teapots".into()).unwrap();
        let now = Instant::now();
        game.receive(json!({"type":"world","epoch":1,"parts":[{"id":2,"definition":{"p":[0,4,6],"s":[3,3,3],"name":"Teapot","group":"Teapots"},"p":[0,4,6]}]}),now).unwrap();
        assert!(!game.physics.map.parts[1].solid);
        game.receive(json!({"type":"world","epoch":1,"parts":[{"id":2,"p":[10,4,6],"color":"#aa22cc"}]}),now).unwrap();
        let x = game.visual_part_pose(2,now + Duration::from_millis(40)).unwrap().0[0];
        assert!((x-6.3212).abs()<0.001);
        game.receive(json!({"type":"world","epoch":1,"parts":[{"id":2,"q":[0,1,0,0]}]}),now).unwrap();
        assert_eq!(game.part_updates[&2].extra["color"],"#aa22cc");
        game.receive(json!({"type":"world","epoch":1,"parts":[{"id":2,"gone":true}]}),now).unwrap();
        game.receive(json!({"type":"world","epoch":1,"parts":[{"id":2,"definition":{"p":[20,4,6],"s":[4,5,2],"name":"Brick"},"p":[20,4,6]}]}),now).unwrap();
        assert_eq!(game.physics.map.parts[2].s,[4.,5.,2.]);
        assert_eq!(game.visual_part_pose(2,now).unwrap().0,[20.,4.,6.]);
        assert!(game.part_updates[&2].extra.get("color").is_none());
        assert!(game.physics.projectile_clearance([20.,4.,0.],[0.,0.,60.],0.25).is_some());
    }
    #[test]
    fn local_mode_is_explicit_and_network_snapshots_keep_their_own_clock() {
        let map = Arc::new(Map::read(br#"{"gameId":"crossroads","parts":[{"p":[0,-1,0],"s":[200,2,200]}],"spawns":[[0,0.04,0]]}"#).unwrap());
        let mut session = GameSession::offline(map, "Offline physics test".into()).unwrap();
        assert!(session.offline);
        let now = Instant::now();
        session.input.sample(crate::input::W, false, true, false);
        for i in 0..120 {
            session.advance(
                STEP,
                0.0,
                false,
                now + Duration::from_secs_f32(i as f32 * STEP),
            );
        }
        assert!(session.physics.position().z < -30.0);
        session.input.clear();
        let at = session.physics.position();
        for _ in 0..30 {
            session.advance(STEP, 0.0, false, now);
        }
        assert!(session.physics.position().distance(at) < 0.01);
    }
}
