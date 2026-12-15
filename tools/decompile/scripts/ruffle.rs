// Independent static check using Ruffle's parser. Never instantiate a player.
fn visit(tags: &[swf::Tag], totals: &mut [usize; 5]) {
    for tag in tags {
        totals[0] += 1;
        match tag {
            swf::Tag::ShowFrame => totals[1] += 1,
            swf::Tag::DoAction(_) => totals[2] += 1,
            swf::Tag::DefineSprite(sprite) => {
                totals[3] += 1;
                visit(&sprite.tags, totals);
            }
            swf::Tag::PlaceObject(_) => totals[4] += 1,
            _ => {}
        }
    }
}
fn actions(input: &[u8], base: usize, records: &mut Vec<(usize, usize, u8)>) {
    use swf::avm1::{read::Reader, types::Action};
    let mut r = Reader::new(input);
    while !r.get_ref().is_empty() {
        let start = r.get_ref().as_ptr() as usize - base;
        let opcode = r.get_ref()[0];
        let op = r.read_action().unwrap();
        let end = r.get_ref().as_ptr() as usize - base;
        records.push((start,end,opcode));
        match op {
            Action::DefineFunction(f) => actions(f.actions,base,records),
            Action::DefineFunction2(f) => actions(f.actions,base,records),
            Action::With(f) => actions(f.actions,base,records),
            Action::Try(t) => {
                actions(t.try_body,base,records);
                if let Some((_, body)) = t.catch_body {actions(body,base,records);}
                if let Some(body) = t.finally_body {actions(body,base,records);}
            }
            Action::Unknown(_) => panic!("unknown opcode"),
            _ => {}
        }
    }
}
fn main() {
    for file in std::env::args().skip(1) {
        let data = std::fs::read(&file).unwrap();
        if file.ends_with(".avm1") {
            let mut rows = vec![];
            actions(&data, data.as_ptr() as usize, &mut rows);
            println!("{}\t{:?}",file,rows);
            continue;
        }
        let body = swf::decompress_swf(data.as_slice()).unwrap();
        let movie = swf::parse_swf(&body).unwrap();
        let mut totals = [0; 5];
        visit(&movie.tags, &mut totals);
        println!("{}\t{}\t{}\t{}\t{:?}",file,movie.header.version(),movie.header.num_frames(),movie.header.frame_rate().to_f64(),totals);
    }
}
