//! One Worker instance per request. No imports, networking or filesystem.
//! The JS caller supplies fresh entropy and the public proving parameters.
use super::*;
use std::cell::RefCell;

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn reserve(size: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|data| {
        data.resize(size, 0);
        data.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn result_len() -> usize {
    OUTPUT.with_borrow(|o| o.len())
}

/// Input is `params_len` bytes of proving parameters followed by a JSON request.
/// Only proofs need the parameters.
#[no_mangle]
pub extern "C" fn run(params_len: usize) -> *const u8 {
    INPUT.with_borrow(|input| {
        let (params, json) = input.split_at(params_len);
        let req: Request = serde_json::from_slice(json).expect("request");
        let out = handle(req, params);
        OUTPUT.with_borrow_mut(|o| {
            *o = out;
            o.as_ptr()
        })
    })
}
