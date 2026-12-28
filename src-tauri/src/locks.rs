//! Taking a lock that a panic cannot jam.

use std::sync::{Mutex, MutexGuard};

/// Lock `mutex`, whether or not something panicked while holding it.
///
/// A poisoned lock stays poisoned until the process ends, so refusing one turns
/// a single failed command into an app that can open nothing. What the locks
/// here guard is safe to go on with: it is re-read from the disk or checked
/// against it, or it is nothing at all.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_lock_survives_a_panic_while_it_was_held() {
        let mutex = Mutex::new(1);
        std::thread::scope(|scope| {
            let panicked = scope
                .spawn(|| {
                    let _held = mutex.lock();
                    panic!("on purpose");
                })
                .join();
            assert!(panicked.is_err());
        });
        assert!(mutex.is_poisoned());
        *lock(&mutex) += 1;
        assert_eq!(*lock(&mutex), 2);
    }
}
