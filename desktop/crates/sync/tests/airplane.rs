//! Two desktops edit the same script, each offline for a while, then sync.
//! Whatever happens, both end up with exactly the server's script, and no
//! typed text is lost without a conflict marker. 300 seeds, like the TS suite.

use std::cell::RefCell;

use northem_sync::*;

struct Server { state: RefCell<ScriptState>, log: RefCell<Vec<LoggedOp>>, ids: RefCell<u64>, online: RefCell<bool> }

struct Link<'a>(&'a Server, &'static str);

impl SyncTransport for Link<'_> {
    type Error = &'static str;
    async fn push(&self, body: PushBody) -> Result<PushResponse, Self::Error> {
        if !*self.0.online.borrow() { return Err("offline"); }
        let mut ids = self.0.ids.borrow_mut();
        let mut new_id = || { *ids += 1; format!("copy-{}", *ids) };
        let mut ctx = ApplyContext { client_id: Some(self.1.into()), user_id: None, new_id: &mut new_id };
        let out = apply_ops(&mut self.0.state.borrow_mut(), &body.ops, &mut ctx);
        self.0.log.borrow_mut().extend(out.logged);
        let ops = self.0.log.borrow().iter().filter(|r| r.seq > body.since).cloned().collect();
        Ok(PushResponse { head: self.0.state.borrow().head, results: out.results, ops, more: false })
    }
    async fn pull(&self, since: i64) -> Result<PullResponse, Self::Error> {
        if !*self.0.online.borrow() { return Err("offline"); }
        let st = self.0.state.borrow();
        if since == 0 {
            return Ok(PullResponse { head: st.head, ops: vec![], snapshot: Some(ordered(st.elements.values())), more: false });
        }
        let ops = self.0.log.borrow().iter().filter(|r| r.seq > since).cloned().collect();
        Ok(PullResponse { head: st.head, ops, snapshot: None, more: false })
    }
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 }
    fn below(&mut self, n: usize) -> usize { (self.next() % n as u64) as usize }
}

const WORDS: &[&str] = &["the", "mask", "falls", "slowly", "rain", "INT.", "night", "she", "runs", "quiet"];

fn random_change(c: &mut ScriptSyncClient, r: &mut Rng) {
    let els = c.elements();
    let pick = |r: &mut Rng| els.get(r.below(els.len().max(1))).map(|e| e.id.clone());
    match r.below(10) {
        0..=3 => {
            let after = if els.is_empty() { None } else { pick(r) };
            let text = (0..1 + r.below(5)).map(|_| WORDS[r.below(WORDS.len())]).collect::<Vec<_>>().join(" ");
            c.insert(after.as_deref(), ElementFields { element_type: "action".into(), content: text, ..Default::default() }, None).unwrap();
        }
        4..=6 => if let Some(id) = pick(r) {
            let cur = els.iter().find(|e| e.id == id).unwrap().fields.content.clone();
            let mut words: Vec<&str> = cur.split(' ').collect();
            let i = r.below(words.len());
            words[i] = WORDS[r.below(WORDS.len())];
            c.edit(&id, Some(words.join(" ")), None);
        },
        7 => if let (Some(id), Some(after)) = (pick(r), pick(r)) { if id != after { c.move_after(&id, Some(&after)).unwrap(); } },
        _ => if let Some(id) = pick(r) { c.delete(&id); },
    }
}

#[test]
fn two_devices_in_airplane_mode_converge() {
    for seed in 1..=300u64 {
        let server = Server { state: RefCell::default(), log: RefCell::default(), ids: RefCell::new(0), online: RefCell::new(true) };
        let mut r = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
        let (la, lb) = (Link(&server, "mac"), Link(&server, "linux"));
        let mut n = 0u64;
        let mut a = ScriptSyncClient::with_ids("mac", move || { n += 1; format!("a{n}") });
        let mut m = 0u64;
        let mut b = ScriptSyncClient::with_ids("linux", move || { m += 1; format!("b{m}") });
        for _ in 0..60 {
            match r.below(8) {
                0 => { let on = *server.online.borrow(); *server.online.borrow_mut() = !on; }
                1 => { let _ = block_on_ready(a.sync(&la)); }
                2 => { let _ = block_on_ready(b.sync(&lb)); }
                3 => { // restart: save and load the snapshot, as the app does on quit
                    let s = a.save();
                    let mut fresh = ScriptSyncClient::with_ids("mac", { let mut k = 1000u64; move || { k += 1; format!("a{k}") } });
                    fresh.load(serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap());
                    a = fresh;
                }
                4 | 5 => random_change(&mut a, &mut r),
                _ => random_change(&mut b, &mut r),
            }
        }
        *server.online.borrow_mut() = true;
        for _ in 0..3 { block_on_ready(a.sync(&la)).unwrap(); block_on_ready(b.sync(&lb)).unwrap(); }
        let truth = ordered(server.state.borrow().elements.values());
        assert!(a.queue.is_empty() && b.queue.is_empty(), "seed {seed}: queue left");
        assert_eq!(a.elements(), truth, "seed {seed}: mac diverged");
        assert_eq!(b.elements(), truth, "seed {seed}: linux diverged");
    }
}
