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
    Ok(())
}
