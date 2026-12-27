-- ASEMAN CHAT database migration: secure multi-user messaging foundation
-- Target: Aseman-Majazi-Test / aseman_majazi / main
CREATE SCHEMA IF NOT EXISTS aseman;
-- Core tables are provisioned in the dedicated Neon project.
-- Enable RLS and install ownership / membership policies on every exposed table.
GRANT USAGE ON SCHEMA aseman TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA aseman TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA aseman TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA aseman GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
CREATE OR REPLACE FUNCTION aseman.is_member(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, aseman, auth
AS $$ SELECT EXISTS (SELECT 1 FROM aseman.conversation_members m WHERE m.conversation_id=cid AND m.user_id=auth.uid()) $$;
CREATE OR REPLACE FUNCTION aseman.is_admin(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, aseman, auth
AS $$ SELECT EXISTS (SELECT 1 FROM aseman.conversation_members m WHERE m.conversation_id=cid AND m.user_id=auth.uid() AND m.member_role IN ('owner','admin')) $$;
CREATE OR REPLACE FUNCTION aseman.is_call_participant(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, aseman, auth
AS $$ SELECT EXISTS (SELECT 1 FROM aseman.call_participants p WHERE p.call_id=cid AND p.user_id=auth.uid()) $$;
REVOKE ALL ON FUNCTION aseman.is_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION aseman.is_admin(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION aseman.is_call_participant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION aseman.is_member(uuid), aseman.is_admin(uuid), aseman.is_call_participant(uuid) TO authenticated;
ALTER TABLE aseman.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_read ON aseman.profiles FOR SELECT TO authenticated USING (NOT is_private OR user_id=auth.uid());
CREATE POLICY profiles_insert ON aseman.profiles FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid());
CREATE POLICY profiles_update ON aseman.profiles FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
ALTER TABLE aseman.conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY conversations_read ON aseman.conversations FOR SELECT TO authenticated USING (aseman.is_member(id));
CREATE POLICY conversations_insert ON aseman.conversations FOR INSERT TO authenticated WITH CHECK (created_by=auth.uid());
CREATE POLICY conversations_update ON aseman.conversations FOR UPDATE TO authenticated USING (aseman.is_admin(id)) WITH CHECK (aseman.is_admin(id));
CREATE POLICY conversations_delete ON aseman.conversations FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM aseman.conversation_members m WHERE m.conversation_id=id AND m.user_id=auth.uid() AND m.member_role='owner'));
ALTER TABLE aseman.conversation_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY members_read ON aseman.conversation_members FOR SELECT TO authenticated USING (aseman.is_member(conversation_id));
CREATE POLICY members_insert ON aseman.conversation_members FOR INSERT TO authenticated WITH CHECK ((user_id=auth.uid() AND EXISTS (SELECT 1 FROM aseman.conversations c WHERE c.id=conversation_id AND c.created_by=auth.uid())) OR aseman.is_admin(conversation_id));
CREATE POLICY members_update ON aseman.conversation_members FOR UPDATE TO authenticated USING (aseman.is_admin(conversation_id) OR user_id=auth.uid()) WITH CHECK (aseman.is_admin(conversation_id) OR user_id=auth.uid());
CREATE POLICY members_delete ON aseman.conversation_members FOR DELETE TO authenticated USING (aseman.is_admin(conversation_id) OR user_id=auth.uid());
ALTER TABLE aseman.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY messages_read ON aseman.messages FOR SELECT TO authenticated USING (aseman.is_member(conversation_id));
CREATE POLICY messages_insert ON aseman.messages FOR INSERT TO authenticated WITH CHECK (sender_id=auth.uid() AND aseman.is_member(conversation_id));
CREATE POLICY messages_update ON aseman.messages FOR UPDATE TO authenticated USING (sender_id=auth.uid() AND aseman.is_member(conversation_id)) WITH CHECK (sender_id=auth.uid() AND aseman.is_member(conversation_id));
CREATE POLICY messages_delete ON aseman.messages FOR DELETE TO authenticated USING (sender_id=auth.uid() AND aseman.is_member(conversation_id));
ALTER TABLE aseman.message_receipts ENABLE ROW LEVEL SECURITY;
CREATE POLICY receipts_read ON aseman.message_receipts FOR SELECT TO authenticated USING (user_id=auth.uid() OR EXISTS (SELECT 1 FROM aseman.messages m WHERE m.id=message_id AND aseman.is_member(m.conversation_id)));
CREATE POLICY receipts_insert ON aseman.message_receipts FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() AND EXISTS (SELECT 1 FROM aseman.messages m WHERE m.id=message_id AND aseman.is_member(m.conversation_id)));
CREATE POLICY receipts_update ON aseman.message_receipts FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
ALTER TABLE aseman.attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY attachments_read ON aseman.attachments FOR SELECT TO authenticated USING (owner_id=auth.uid() OR (message_id IS NOT NULL AND EXISTS (SELECT 1 FROM aseman.messages m WHERE m.id=message_id AND aseman.is_member(m.conversation_id))));
CREATE POLICY attachments_insert ON aseman.attachments FOR INSERT TO authenticated WITH CHECK (owner_id=auth.uid());
CREATE POLICY attachments_update ON aseman.attachments FOR UPDATE TO authenticated USING (owner_id=auth.uid()) WITH CHECK (owner_id=auth.uid());
CREATE POLICY attachments_delete ON aseman.attachments FOR DELETE TO authenticated USING (owner_id=auth.uid());
ALTER TABLE aseman.calls ENABLE ROW LEVEL SECURITY;
CREATE POLICY calls_read ON aseman.calls FOR SELECT TO authenticated USING (caller_id=auth.uid() OR aseman.is_call_participant(id));
CREATE POLICY calls_insert ON aseman.calls FOR INSERT TO authenticated WITH CHECK (caller_id=auth.uid());
CREATE POLICY calls_update ON aseman.calls FOR UPDATE TO authenticated USING (caller_id=auth.uid() OR aseman.is_call_participant(id)) WITH CHECK (caller_id=auth.uid() OR aseman.is_call_participant(id));
ALTER TABLE aseman.call_participants ENABLE ROW LEVEL SECURITY;
CREATE POLICY call_participants_read ON aseman.call_participants FOR SELECT TO authenticated USING (user_id=auth.uid() OR EXISTS (SELECT 1 FROM aseman.calls c WHERE c.id=call_id AND (c.caller_id=auth.uid() OR aseman.is_call_participant(c.id))));
CREATE POLICY call_participants_insert ON aseman.call_participants FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid() OR EXISTS (SELECT 1 FROM aseman.calls c WHERE c.id=call_id AND c.caller_id=auth.uid()));
CREATE POLICY call_participants_update ON aseman.call_participants FOR UPDATE TO authenticated USING (user_id=auth.uid() OR EXISTS (SELECT 1 FROM aseman.calls c WHERE c.id=call_id AND c.caller_id=auth.uid())) WITH CHECK (user_id=auth.uid() OR EXISTS (SELECT 1 FROM aseman.calls c WHERE c.id=call_id AND c.caller_id=auth.uid()));
ALTER TABLE aseman.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY notifications_own ON aseman.notifications FOR ALL TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
ALTER TABLE aseman.blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY blocks_own ON aseman.blocks FOR ALL TO authenticated USING (blocker_id=auth.uid()) WITH CHECK (blocker_id=auth.uid());
ALTER TABLE aseman.user_presence ENABLE ROW LEVEL SECURITY;
CREATE POLICY presence_read ON aseman.user_presence FOR SELECT TO authenticated USING (true);
CREATE POLICY presence_insert ON aseman.user_presence FOR INSERT TO authenticated WITH CHECK (user_id=auth.uid());
CREATE POLICY presence_update ON aseman.user_presence FOR UPDATE TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
ALTER TABLE aseman.push_devices ENABLE ROW LEVEL SECURITY;
CREATE POLICY push_devices_own ON aseman.push_devices FOR ALL TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
