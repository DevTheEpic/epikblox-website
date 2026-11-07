use anyhow::{Result, ensure};
use epikblox_native::{
    input,
    service::{Api, GameRequest, prepare_game},
    session::GameSession,
};
use std::{
    path::Path,
    time::{Duration, Instant},
};
fn main() -> Result<()> {
    let origin = std::env::args().nth(1).expect("local fixture origin");
    let api = Api::at(&origin)?;
    let api2 = Api::at(&origin)?;
    api.login("NativeFixtureOne", "fixture-only", "")?;
    api2.login("NativeFixtureTwo", "fixture-only", "")?;
    let assets = Path::new(env!("CARGO_MANIFEST_DIR")).join("assets");
    let request = || GameRequest {
        game: "crossroads".into(),
        server: None,
    };
    let mut a = GameSession::new(prepare_game(&api, request(), &assets)?)?;
    let mut b = GameSession::new(prepare_game(&api2, request(), &assets)?)?;
    let start = Instant::now();
    let mut actions = false;
    let mut ticks = 0u64;
    while start.elapsed() < Duration::from_secs(8) {
        ticks += 1;
        let now = Instant::now();
        a.poll(now);
        b.poll(now);
        ensure!(
            a.failure.is_none() && b.failure.is_none(),
            "Session failed: {:?} {:?}",
            a.failure,
            b.failure
        );
        if a.connected() && b.connected() {
            if !actions {
                a.equip(1)?;
                a.send_chat("Native transport check")?;
                actions = true;
            }
            a.input.sample(
                if start.elapsed().as_secs() < 4 {
                    input::W
                } else {
                    0
                },
                false,
                true,
                false,
            );
            b.input.sample(0, false, true, false);
            a.advance(1. / 60., 0., false, now);
            b.advance(1. / 60., 0., false, now);
        }
        std::thread::sleep(Duration::from_secs_f64(1. / 60.));
    }
    println!(
        "Simulated {ticks} ticks; acknowledgements: {:?}, {:?}",
        a.my_player.as_ref().map(|p| p.ack),
        b.my_player.as_ref().map(|p| p.ack)
    );
    ensure!(
        a.connected() && b.connected(),
        "Both clients must receive real welcome messages."
    );
    ensure!(
        a.render_players(Instant::now()).len() == 2 && b.render_players(Instant::now()).len() == 2,
        "Both clients must see each other."
    );
    ensure!(
        a.my_player.as_ref().is_some_and(|p| p.ack > 60),
        "Authoritative movement acknowledgements did not arrive."
    );
    ensure!(
        a.my_player.as_ref().is_some_and(|p| p.equipped == 1),
        "Server equipment acknowledgement did not arrive."
    );
    ensure!(
        b.chat
            .iter()
            .any(|line| line.text == "Native transport check" && line.name == "NativeFixtureOne"),
        "Real filtered chat did not reach the second client."
    );
    println!(
        "Two native clients joined the authoritative server; movement, remote players, equipment and chat passed."
    );
    drop(a);
    drop(b);
    let id = "12345678-1234-4234-9234-123456789012";
    let request = || GameRequest {
        game: format!("build:{id}"),
        server: None,
    };
    let mut a = GameSession::new(prepare_game(&api, request(), &assets)?)?;
    let mut b = GameSession::new(prepare_game(&api2, request(), &assets)?)?;
    let start = Instant::now();
    let mut saved = false;
    while start.elapsed() < Duration::from_secs(10) {
        let now = Instant::now();
        a.poll(now);
        b.poll(now);
        ensure!(
            a.failure.is_none() && b.failure.is_none(),
            "Build connection failed: {:?} {:?}",
            a.failure,
            b.failure
        );
        if a.connected() && b.connected() && !saved {
            let part = serde_json::json!({"id":"native-brick","name":"Native Brick","p":[0,2,8],"s":[4,4,2],"q":[0,0,0,1],"shape":1,"color":"#0d69ac","surface":"studs","locked":false});
            let result=api.json(reqwest::Method::POST,&format!("/api/build/games/{id}/edits"),Some(&serde_json::json!({"operationId":"native-check","edits":[{"id":"native-brick","before":null,"after":part}]})))?;
            ensure!(
                result["world"]["parts"]
                    .as_array()
                    .is_some_and(|p| p.len() == 2),
                "Native edit did not save"
            );
            saved = true;
        }
        if a.connected() {
            a.advance(1. / 60., 0., false, now);
        }
        if b.connected() {
            b.advance(1. / 60., 0., false, now);
        }
        std::thread::sleep(Duration::from_secs_f64(1. / 60.));
        if saved && a.physics.map.parts.len() == 2 && b.physics.map.parts.len() == 2 {
            break;
        }
    }
    ensure!(
        saved && a.connected() && b.connected(),
        "Both native editors must join the real Build room"
    );
    ensure!(
        a.physics.map.parts.len() == 2 && b.physics.map.parts.len() == 2,
        "Saved edits did not reach both native physics worlds"
    );
    ensure!(
        api.current_user()?["username"] == "NativeFixtureOne"
            && api2.current_user()?["username"] == "NativeFixtureTwo",
        "The game connection changed a website sign-in cookie."
    );
    println!(
        "Two native editors joined the real Build room; saved changes reached both clients and collision maps."
    );
    Ok(())
}
