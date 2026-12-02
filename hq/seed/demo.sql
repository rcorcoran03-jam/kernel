-- Demo leads. Invented businesses, synthetic figures: safe to show.
INSERT INTO leads (id, name, business, email, website, source, stage, next_step, due_date, tags_json, brief_id, brief_status, intake_json, created_at) VALUES
 ('lead_kettle','Tess Avery','Brass Kettle Roasting','tess@brasskettle.example','brasskettle.example','scan','call',
   'Book the follow-up call', date('now','-2 days'), '[]', 'bk-001','sent',
   '{"room":"More time with the roaster instead of the spreadsheet.","stuck":"Every microlot gets re-planned by hand.","admire":"Dogwood''s consistency"}',
   strftime('%Y-%m-%dT%H:%M:%SZ','now','-21 days')),
 ('lead_rivet','Sofie Marchetti','Rivet & Flax Studio','sofie@rivetflax.example',NULL,'lab-inquiry','negotiation',
   'Send the revised proposal', date('now','+3 days'), '["Referral"]', NULL,NULL,NULL,
   strftime('%Y-%m-%dT%H:%M:%SZ','now','-34 days')),
 ('lead_halden','Owen Brandt','Halden Property Group','owen@halden.example',NULL,'core-inquiry','new',
   NULL, NULL, '[]', 'hp-002','pending', '{"message":"Saw the Suite page, curious what it would take."}',
   strftime('%Y-%m-%dT%H:%M:%SZ','now','-3 days')),
 ('lead_millbluff','Jonah Reyes','Mill Bluff Coffee','jonah@millbluff.example',NULL,'contact','sent',
   'Check in if no reply', date('now','-9 days'), '[]', NULL,NULL,NULL,
   strftime('%Y-%m-%dT%H:%M:%SZ','now','-40 days')),
 ('lead_northline','Dana Whitlock','Northline Partners','dana@northline.example',NULL,'referral','alumni',
   NULL, NULL, '["Referral"]', NULL,NULL,NULL,
   strftime('%Y-%m-%dT%H:%M:%SZ','now','-210 days'));

INSERT INTO notes (id, lead_id, kind, text, by, at) VALUES
 ('n1','lead_kettle','system','Lead arrived from scan.','hq', strftime('%Y-%m-%dT%H:%M:%SZ','now','-21 days')),
 ('n2','lead_kettle','brief','Brief sent to tess@brasskettle.example.','hq', strftime('%Y-%m-%dT%H:%M:%SZ','now','-20 days')),
 ('n3','lead_kettle','call','Walked through the batch-size problem. Wants a pilot on one microlot.','hq', strftime('%Y-%m-%dT%H:%M:%SZ','now','-14 days')),
 ('n4','lead_rivet','note','Scope settled: bookings and billing, not the website.','hq', strftime('%Y-%m-%dT%H:%M:%SZ','now','-5 days'));

INSERT INTO events (id, kind, source, source_key, lead_id, occurred_at, payload_json) VALUES
 ('e1','stage.set','hq','lead_kettle:sent:1','lead_kettle', strftime('%Y-%m-%dT%H:%M:%SZ','now','-20 days'),'{"stage":"sent"}'),
 ('e2','stage.set','hq','lead_kettle:call:1','lead_kettle', strftime('%Y-%m-%dT%H:%M:%SZ','now','-14 days'),'{"stage":"call"}'),
 ('e3','stage.set','hq','lead_rivet:negotiation:1','lead_rivet', strftime('%Y-%m-%dT%H:%M:%SZ','now','-6 days'),'{"stage":"negotiation"}'),
 ('e4','stage.set','hq','lead_northline:alumni:1','lead_northline', strftime('%Y-%m-%dT%H:%M:%SZ','now','-120 days'),'{"stage":"alumni"}');

INSERT INTO documents (id, lead_id, kind, reference) VALUES ('doc_rivet','lead_rivet','proposal','KL-2026-003');
INSERT INTO document_versions (id, document_id, version, status, body_json, total_cents, created_at) VALUES
 ('dv_rivet_1','doc_rivet',1,'draft',
  '{"status":"draft","discovery":1000,"credit":false,"lab":5000,"reviewDays":90,"handoff":"","targets":[{"label":"Weekly hours on admin","short":"Admin hours","unit":"hrs","kind":"number","baseline":9,"target":4,"months":[8,6,null],"amount":750,"source":"Owner''s time log"},{"label":"Balances paid in full before the event","short":"Paid on time","unit":"%","kind":"number","baseline":55,"target":90,"months":[null,null,null],"amount":750,"source":"Booking system"},{"label":"Bookings through the new system","short":"Through the system","unit":"%","kind":"number","baseline":20,"target":80,"months":[null,null,null],"amount":750,"source":"Booking system"},{"label":"Teach one: the team makes a change on their own","short":"Teach one","unit":"","kind":"done","done":false,"amount":750,"source":"Month-3 review"}]}',
  900000, strftime('%Y-%m-%dT%H:%M:%SZ','now','-6 days'));
