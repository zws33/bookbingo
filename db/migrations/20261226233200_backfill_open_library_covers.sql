-- migrate:up
set lock_timeout = '5s';

-- Cover IDs were found in Open Library's work or edition metadata; the edition
-- keys below record their provenance. No network calls run during migration.
update books b
   set thumbnail_url = 'https://covers.openlibrary.org/b/id/' || v.cover_id || '-M.jpg'
  from (values
    ('6a148018b8bd8f7b5f0b1befacdad59f', '/works/OL45399902W', 15243065), -- Canon: /books/OL62400718M
    ('a1235d8850bcdd22a4f985c9681aa7f6', '/works/OL34029114W', 14622147), -- Invitation to a Banquet: /books/OL46801092M
    ('b0a0862c13750eb6ec32b4590d822f09', '/works/OL45399274W', 15254324), -- London Falling: /books/OL61865437M
    ('c12d92746c70d6b1a4a4845c60c706de', '/works/OL39663865W', 15227615), -- Quicksilver: /books/OL62084524M
    ('cb6e0672ebe9126e32c4c91e1afea0c3', '/works/OL45344714W', 15259225), -- The Tapestry of Fate: /books/OL61801924M
    ('f01ef853b206d3b7caac11da7ac7f20d', '/works/OL42425938W', 15067081), -- The Raven Scholar: /books/OL57748874M
    ('f263f72879de4db6fb9656f9e7e15c35', '/works/OL42398143W', 15162567), -- The Knight and the Moth: /books/OL61134784M
    ('222dca319947abf325102ea53e285a1e', '/works/OL42407766W', 15212284), -- Killing Stella: /books/OL57537302M
    ('7a052e23d3b545b0e7134ae919f4d39e', '/works/OL24848242W', 15277856), -- The Dungeon Anarchist's Cookbook: /books/OL63055346M
    ('4e7a8225dfa2fbde41db7d3582beddd6', '/works/OL31129826W', 15091093), -- Forest Euphoria: /books/OL57760349M
    ('bf1e458d42c9e80429cc6178f4ae6dc3', '/works/OL45974339W', 15254529), -- The Pirate Queen: /books/OL62546326M
    ('bb170d8ff34e45d8043bffc09256e4c0', '/works/OL25314616W', 12421385), -- Dressing the Resistance: /books/OL33902430M
    ('9d8fe5c783e0c3a46580e6fdd089c8f3', '/works/OL36748104W', 15258913), -- The Eye of the Bedlam Bride: work
    ('374cfc13816615aa7bfa3df8c306ba49', '/works/OL24848267W', 14840835), -- The Gate of the Feral Gods: /books/OL57658357M
    ('cd4e7f1c3603b9a87c3f4410e531b3b0', '/works/OL37572496W', 14621248), -- Everyone Who Is Gone Is Here: /books/OL50728881M
    ('886a87d98fcca4f1aa84bcf82dc9d5cb', '/works/OL42410218W', 15264937), -- Bat Eater: /books/OL62674825M
    ('1ba114f83c560edccb4dbb862799301a', '/works/OL44548402W', 15164855), -- Midnight Timetable: /books/OL60832659M
    ('897934142737c16ebfa11ddfaaa4e974', '/works/OL34721292W', 15258912), -- The Butcher's Masquerade: /books/OL62599822M
    ('627883faa723b8853b8218e472c87583', '/works/OL44344307W', 15769650), -- A Parade of Horribles: /books/OL63944221M
    ('fbb40b342792d84434194f7587fac430', '/works/OL45941657W', 15249918) -- We Were Forbidden: /books/OL62502546M
  ) as v(book_id, work_key, cover_id)
 where b.id = v.book_id
   and b.thumbnail_url is null
   and exists (
     select 1 from book_external_refs r
      where r.book_id = b.id
        and r.source = 'openLibrary'
        and r.external_id = v.work_key
   );

-- migrate:down
-- Empty: later writes cannot be distinguished from this backfill.

