//! Network integration driver. Each process runs the player engine with its own account.
use anyhow::{Context, Result, ensure};
use epikblox_native::{
    input,
    service::{Api, GameRequest, prepare_game},
    session::GameSession,
};
use serde_json::json;
use std::{
    io::{self, BufRead, Write},
    path::Path,
    sync::mpsc,
    time::{Duration, Instant},
};

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    ensure!(args.len() == 3, "Expected fixture URL, account, and game");
    let url = url::Url::parse(&args[0])?;
    ensure!(
        url.scheme() == "http" && url.host_str() == Some("127.0.0.1"),
        "Local test service required"
    );
    let api = Api::at(&args[0])?;
    api.login(&args[1], "fixture-only", "")?;
    let request = GameRequest {
        game: args[2].clone(),
        server: None,
    };
    let assets = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets");
    let mut game = GameSession::new(prepare_game(&api, request, &assets)?)?;
    let beacon = game
        .physics
        .map
        .parts
        .iter()
        .position(|p| p.extra.get("id").and_then(|v| v.as_str()) == Some("beacon"))
        .context("Published map omitted the Studio beacon")?;
    let (commands, inputs) = mpsc::channel();
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            if commands.send(line).is_err() {
                return;
            }
        }
        let _ = commands.send("exit".into());
    });
    let mut movement = 0;
    let mut previous = Instant::now();
    let mut reported = previous;
    let mut slow = false;
    let mut receive_only = false;
    let mut last_slow_poll = previous;
    let mut slow_polls = 0u32;
    loop {
        let now = Instant::now();
        for command in inputs.try_iter() {
            match command.as_str() {
                "forward" => movement = input::S, // Move toward the beacon at positive Z.
                "stop" => movement = 0,
                "backward" => movement = input::W,
                "slow" => {
                    slow = true;
                    receive_only = true;
                    movement = 0;
                    last_slow_poll = now;
                }
                "drain" => slow = false,
                "resume" => {
                    slow = false;
                    receive_only = false;
                }
                "exit" => return Ok(()),
                _ => anyhow::bail!("Unknown test input"),
            }
        }
        if slow && now.duration_since(last_slow_poll) < Duration::from_millis(2500) {
            std::thread::sleep(Duration::from_millis(8));
            continue;
        }
        if slow { last_slow_poll = now; slow_polls += 1; }
        game.poll(now);
        if let Some(reason) = &game.failure {
            println!("{}", json!({"failure":reason}));
            return Ok(());
        }
        if game.connected() {
            game.input.sample(movement, false, true, false);
            // A stopped main loop needs no new input packets. Test inbound backpressure
            // independently of outbound failure or the unacknowledged-input limit.
            if !receive_only {
                game.advance(now.duration_since(previous).as_secs_f32(), 0., false, now);
            }
            if now.duration_since(reported) >= Duration::from_millis(100) {
                reported = now;
                let players: Vec<_> = game
                    .render_players(now)
                    .iter()
                    .map(|p| json!({"name":p.name,"p":p.p}))
                    .collect();
                let color = game
                    .part_updates
                    .get(&beacon)
                    .and_then(|u| u.extra.get("color"))
                    .and_then(|v| v.as_str())
                    .unwrap_or(&game.physics.map.parts[beacon].color);
                let actor = game.my_player.as_ref().context("Missing local character")?;
                println!(
                    "{}",
                    json!({"slowPolls":slow_polls,"game":game.game,"player":actor.name,"id":actor.id,"position":game.physics.position().to_array(),"authority":actor.p,"ack":actor.ack,"players":players,"color":color,"ui":game.place_ui.lines()})
                );
                io::stdout().flush()?;
            }
        }
        previous = now;
        std::thread::sleep(Duration::from_millis(8));
    }
}
