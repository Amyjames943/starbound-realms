//! Integration test covering the scout-then-claim flow in `galaxy-map`.

use galaxy_map::{GalaxyMapContract, GalaxyMapContractClient};
use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::{vec, Address, Env};

const GRID_SIZE: u32 = 3;

#[test]
fn player_can_scout_then_claim_the_same_system() {
    let env = Env::default();
    env.mock_all_auths();

    let admin = Address::generate(&env);
    let player = Address::generate(&env);
    let system_id = 0u32;

    let galaxy_id = env.register(GalaxyMapContract, ());
    let galaxy = GalaxyMapContractClient::new(&env, &galaxy_id);
    galaxy.initialize(&admin, &GRID_SIZE);

    env.ledger().set_timestamp(1_000);
    galaxy.scout_system(&player, &system_id);

    // Scout record is persisted before claiming.
    assert_eq!(galaxy.get_scouted(&player), vec![&env, system_id]);
    assert_eq!(galaxy.get_system(&system_id).owner, None);

    env.ledger().set_timestamp(1_060);
    galaxy.claim_system(&player, &system_id);

    // Both the scout record and the claim succeed consistently.
    assert_eq!(galaxy.get_scouted(&player), vec![&env, system_id]);
    assert_eq!(galaxy.get_system(&system_id).owner, Some(player.clone()));
    assert_eq!(galaxy.get_player_systems(&player), vec![&env, system_id]);
}
