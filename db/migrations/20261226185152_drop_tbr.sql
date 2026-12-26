-- migrate:up
set lock_timeout = '5s';

drop table tbr_entry_tags;
drop table tbr_entries;

-- migrate:down
