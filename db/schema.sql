--
-- PostgreSQL database dump
--

\restrict bookbingo

-- Dumped from database version 18.7
-- Dumped by pg_dump version 18.7

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: challenge_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.challenge_status AS ENUM (
    'draft',
    'active',
    'complete'
);


ALTER TYPE public.challenge_status OWNER TO postgres;

--
-- Name: member_role; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.member_role AS ENUM (
    'member',
    'admin',
    'owner'
);


ALTER TYPE public.member_role OWNER TO postgres;

--
-- Name: membership_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.membership_status AS ENUM (
    'active',
    'left',
    'removed'
);


ALTER TYPE public.membership_status OWNER TO postgres;

--
-- Name: reading_scoring_tags_respect_cap(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.reading_scoring_tags_respect_cap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
declare
  cap integer;
  held integer;
begin
  -- Null for a freebie reading: that null is the exemption. A missing reading
  -- is unreachable here, the eligible-tags foreign key having already resolved.
  select c.tag_cap into cap
    from readings r
    join challenges c on c.id = r.challenge_id
   where r.id = new.reading_id and not r.is_freebie
     for update of r;

  if cap is null then
    return new;
  end if;

  select count(*) into held
    from reading_scoring_tags where reading_id = new.reading_id;

  if held >= cap then
    raise exception 'scoring tags exceed the challenge tag cap'
      using errcode = '23514', constraint = 'reading_scoring_tags_cap';
  end if;

  return new;
end;
$$;


ALTER FUNCTION public.reading_scoring_tags_respect_cap() OWNER TO postgres;

--
-- Name: readings_clearing_freebie_respects_cap(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.readings_clearing_freebie_respects_cap() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public'
    AS $$
begin
  if old.is_freebie and not new.is_freebie
     and (select count(*) from reading_scoring_tags where reading_id = old.id)
         > (select tag_cap from challenges where id = old.challenge_id)
  then
    raise exception 'reading is over the tag cap without its freebie'
      using errcode = '23514', constraint = 'readings_freebie_cap';
  end if;
  return new;
end;
$$;


ALTER FUNCTION public.readings_clearing_freebie_respects_cap() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: book_external_refs; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.book_external_refs (
    book_id text NOT NULL,
    source text NOT NULL,
    external_id text NOT NULL,
    details jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.book_external_refs OWNER TO postgres;

--
-- Name: books; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.books (
    id text NOT NULL,
    title text NOT NULL,
    author text NOT NULL,
    thumbnail_url text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT books_author_check CHECK ((length(btrim(author)) > 0)),
    CONSTRAINT books_id_check CHECK ((id ~ '^[0-9a-f]{32}$'::text)),
    CONSTRAINT books_title_check CHECK ((length(btrim(title)) > 0))
);


ALTER TABLE public.books OWNER TO postgres;

--
-- Name: challenge_scoring_config; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.challenge_scoring_config (
    challenge_id uuid NOT NULL,
    engine text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT challenge_scoring_config_engine_check CHECK ((engine = 'SHIFTED_HARMONIC'::text))
);


ALTER TABLE public.challenge_scoring_config OWNER TO postgres;

--
-- Name: challenges; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.challenges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    tag_cap integer NOT NULL,
    status public.challenge_status DEFAULT 'draft'::public.challenge_status NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone,
    CONSTRAINT challenges_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 100))),
    CONSTRAINT challenges_tag_cap_check CHECK ((tag_cap > 0))
);


ALTER TABLE public.challenges OWNER TO postgres;

--
-- Name: join_codes; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.join_codes (
    code text NOT NULL,
    challenge_id uuid NOT NULL,
    created_by text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT join_codes_code_check CHECK ((code ~ '^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$'::text))
);


ALTER TABLE public.join_codes OWNER TO postgres;

--
-- Name: memberships; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.memberships (
    challenge_id uuid NOT NULL,
    user_id text NOT NULL,
    role public.member_role DEFAULT 'member'::public.member_role NOT NULL,
    status public.membership_status DEFAULT 'active'::public.membership_status NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone
);


ALTER TABLE public.memberships OWNER TO postgres;

--
-- Name: reading_eligible_tags; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.reading_eligible_tags (
    reading_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    challenge_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.reading_eligible_tags OWNER TO postgres;

--
-- Name: reading_scoring_tags; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.reading_scoring_tags (
    reading_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    challenge_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.reading_scoring_tags OWNER TO postgres;

--
-- Name: reading_tags; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.reading_tags (
    reading_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    challenge_id uuid NOT NULL
);


ALTER TABLE public.reading_tags OWNER TO postgres;

--
-- Name: readings; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.readings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    challenge_id uuid NOT NULL,
    user_id text NOT NULL,
    book_id text NOT NULL,
    is_freebie boolean DEFAULT false NOT NULL,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone,
    notes text,
    CONSTRAINT readings_notes_check CHECK ((length(notes) <= 2000))
);


ALTER TABLE public.readings OWNER TO postgres;

--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.schema_migrations (
    version character varying NOT NULL
);


ALTER TABLE public.schema_migrations OWNER TO postgres;

--
-- Name: tags; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.tags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    challenge_id uuid NOT NULL,
    label text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tags_label_check CHECK (((length(btrim(label)) >= 1) AND (length(btrim(label)) <= 100)))
);


ALTER TABLE public.tags OWNER TO postgres;

--
-- Name: tbr_entries; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.tbr_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    challenge_id uuid NOT NULL,
    user_id text NOT NULL,
    book_id text NOT NULL,
    notes text,
    added_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone,
    CONSTRAINT tbr_entries_notes_check CHECK ((length(notes) <= 2000))
);


ALTER TABLE public.tbr_entries OWNER TO postgres;

--
-- Name: tbr_entry_tags; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.tbr_entry_tags (
    tbr_entry_id uuid NOT NULL,
    tag_id uuid NOT NULL,
    challenge_id uuid NOT NULL
);


ALTER TABLE public.tbr_entry_tags OWNER TO postgres;

--
-- Name: users; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.users (
    id text NOT NULL,
    name text DEFAULT 'User'::text NOT NULL,
    photo_url text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone
);


ALTER TABLE public.users OWNER TO postgres;

--
-- Name: book_external_refs book_external_refs_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.book_external_refs
    ADD CONSTRAINT book_external_refs_pkey PRIMARY KEY (book_id, source, external_id);


--
-- Name: book_external_refs book_external_refs_source_external_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.book_external_refs
    ADD CONSTRAINT book_external_refs_source_external_id_key UNIQUE (source, external_id);


--
-- Name: books books_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_pkey PRIMARY KEY (id);


--
-- Name: challenge_scoring_config challenge_scoring_config_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.challenge_scoring_config
    ADD CONSTRAINT challenge_scoring_config_pkey PRIMARY KEY (challenge_id);


--
-- Name: challenges challenges_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.challenges
    ADD CONSTRAINT challenges_pkey PRIMARY KEY (id);


--
-- Name: join_codes join_codes_challenge_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.join_codes
    ADD CONSTRAINT join_codes_challenge_id_key UNIQUE (challenge_id);


--
-- Name: join_codes join_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.join_codes
    ADD CONSTRAINT join_codes_pkey PRIMARY KEY (code);


--
-- Name: memberships memberships_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_pkey PRIMARY KEY (challenge_id, user_id);


--
-- Name: reading_eligible_tags reading_eligible_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_eligible_tags
    ADD CONSTRAINT reading_eligible_tags_pkey PRIMARY KEY (reading_id, tag_id);


--
-- Name: reading_eligible_tags reading_eligible_tags_reading_id_challenge_id_tag_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_eligible_tags
    ADD CONSTRAINT reading_eligible_tags_reading_id_challenge_id_tag_id_key UNIQUE (reading_id, challenge_id, tag_id);


--
-- Name: reading_scoring_tags reading_scoring_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_scoring_tags
    ADD CONSTRAINT reading_scoring_tags_pkey PRIMARY KEY (reading_id, tag_id);


--
-- Name: reading_tags reading_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_tags
    ADD CONSTRAINT reading_tags_pkey PRIMARY KEY (reading_id, tag_id);


--
-- Name: readings readings_id_challenge_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.readings
    ADD CONSTRAINT readings_id_challenge_id_key UNIQUE (id, challenge_id);


--
-- Name: readings readings_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.readings
    ADD CONSTRAINT readings_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (version);


--
-- Name: tags tags_id_challenge_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_id_challenge_id_key UNIQUE (id, challenge_id);


--
-- Name: tags tags_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_pkey PRIMARY KEY (id);


--
-- Name: tbr_entries tbr_entries_id_challenge_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entries
    ADD CONSTRAINT tbr_entries_id_challenge_id_key UNIQUE (id, challenge_id);


--
-- Name: tbr_entries tbr_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entries
    ADD CONSTRAINT tbr_entries_pkey PRIMARY KEY (id);


--
-- Name: tbr_entry_tags tbr_entry_tags_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entry_tags
    ADD CONSTRAINT tbr_entry_tags_pkey PRIMARY KEY (tbr_entry_id, tag_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: memberships_user_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX memberships_user_status_idx ON public.memberships USING btree (user_id, status);


--
-- Name: reading_eligible_tags_tag_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX reading_eligible_tags_tag_idx ON public.reading_eligible_tags USING btree (tag_id);


--
-- Name: reading_scoring_tags_tag_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX reading_scoring_tags_tag_idx ON public.reading_scoring_tags USING btree (tag_id);


--
-- Name: reading_tags_tag_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX reading_tags_tag_idx ON public.reading_tags USING btree (tag_id);


--
-- Name: readings_book_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX readings_book_idx ON public.readings USING btree (book_id);


--
-- Name: readings_challenge_user_read_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX readings_challenge_user_read_at_idx ON public.readings USING btree (challenge_id, user_id, read_at DESC NULLS LAST, created_at DESC);


--
-- Name: readings_one_freebie_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX readings_one_freebie_idx ON public.readings USING btree (challenge_id, user_id) WHERE is_freebie;


--
-- Name: tags_challenge_label_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX tags_challenge_label_idx ON public.tags USING btree (challenge_id, lower(label));


--
-- Name: tbr_entries_book_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tbr_entries_book_idx ON public.tbr_entries USING btree (book_id);


--
-- Name: tbr_entries_challenge_user_added_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tbr_entries_challenge_user_added_at_idx ON public.tbr_entries USING btree (challenge_id, user_id, added_at DESC);


--
-- Name: tbr_entry_tags_tag_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tbr_entry_tags_tag_idx ON public.tbr_entry_tags USING btree (tag_id);


--
-- Name: reading_scoring_tags reading_scoring_tags_cap; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER reading_scoring_tags_cap BEFORE INSERT ON public.reading_scoring_tags FOR EACH ROW EXECUTE FUNCTION public.reading_scoring_tags_respect_cap();


--
-- Name: reading_scoring_tags reading_scoring_tags_cap_move; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER reading_scoring_tags_cap_move BEFORE UPDATE OF reading_id ON public.reading_scoring_tags FOR EACH ROW WHEN ((new.reading_id IS DISTINCT FROM old.reading_id)) EXECUTE FUNCTION public.reading_scoring_tags_respect_cap();


--
-- Name: readings readings_freebie_cap; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER readings_freebie_cap BEFORE UPDATE OF is_freebie ON public.readings FOR EACH ROW EXECUTE FUNCTION public.readings_clearing_freebie_respects_cap();


--
-- Name: book_external_refs book_external_refs_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.book_external_refs
    ADD CONSTRAINT book_external_refs_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE CASCADE;


--
-- Name: books books_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.books
    ADD CONSTRAINT books_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: challenge_scoring_config challenge_scoring_config_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.challenge_scoring_config
    ADD CONSTRAINT challenge_scoring_config_challenge_id_fkey FOREIGN KEY (challenge_id) REFERENCES public.challenges(id) ON DELETE CASCADE;


--
-- Name: challenges challenges_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.challenges
    ADD CONSTRAINT challenges_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: join_codes join_codes_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.join_codes
    ADD CONSTRAINT join_codes_challenge_id_fkey FOREIGN KEY (challenge_id) REFERENCES public.challenges(id) ON DELETE RESTRICT;


--
-- Name: join_codes join_codes_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.join_codes
    ADD CONSTRAINT join_codes_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: memberships memberships_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_challenge_id_fkey FOREIGN KEY (challenge_id) REFERENCES public.challenges(id) ON DELETE RESTRICT;


--
-- Name: memberships memberships_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.memberships
    ADD CONSTRAINT memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: reading_eligible_tags reading_eligible_tags_reading_id_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_eligible_tags
    ADD CONSTRAINT reading_eligible_tags_reading_id_challenge_id_fkey FOREIGN KEY (reading_id, challenge_id) REFERENCES public.readings(id, challenge_id) ON DELETE RESTRICT;


--
-- Name: reading_eligible_tags reading_eligible_tags_tag_id_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_eligible_tags
    ADD CONSTRAINT reading_eligible_tags_tag_id_challenge_id_fkey FOREIGN KEY (tag_id, challenge_id) REFERENCES public.tags(id, challenge_id) ON DELETE RESTRICT;


--
-- Name: reading_scoring_tags reading_scoring_tags_reading_id_challenge_id_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_scoring_tags
    ADD CONSTRAINT reading_scoring_tags_reading_id_challenge_id_tag_id_fkey FOREIGN KEY (reading_id, challenge_id, tag_id) REFERENCES public.reading_eligible_tags(reading_id, challenge_id, tag_id) ON DELETE RESTRICT;


--
-- Name: reading_tags reading_tags_reading_id_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_tags
    ADD CONSTRAINT reading_tags_reading_id_challenge_id_fkey FOREIGN KEY (reading_id, challenge_id) REFERENCES public.readings(id, challenge_id) ON DELETE RESTRICT;


--
-- Name: reading_tags reading_tags_tag_id_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.reading_tags
    ADD CONSTRAINT reading_tags_tag_id_challenge_id_fkey FOREIGN KEY (tag_id, challenge_id) REFERENCES public.tags(id, challenge_id) ON DELETE RESTRICT;


--
-- Name: readings readings_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.readings
    ADD CONSTRAINT readings_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE RESTRICT;


--
-- Name: readings readings_challenge_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.readings
    ADD CONSTRAINT readings_challenge_id_user_id_fkey FOREIGN KEY (challenge_id, user_id) REFERENCES public.memberships(challenge_id, user_id) ON DELETE RESTRICT;


--
-- Name: tags tags_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tags
    ADD CONSTRAINT tags_challenge_id_fkey FOREIGN KEY (challenge_id) REFERENCES public.challenges(id) ON DELETE RESTRICT;


--
-- Name: tbr_entries tbr_entries_book_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entries
    ADD CONSTRAINT tbr_entries_book_id_fkey FOREIGN KEY (book_id) REFERENCES public.books(id) ON DELETE RESTRICT;


--
-- Name: tbr_entries tbr_entries_challenge_id_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entries
    ADD CONSTRAINT tbr_entries_challenge_id_user_id_fkey FOREIGN KEY (challenge_id, user_id) REFERENCES public.memberships(challenge_id, user_id) ON DELETE RESTRICT;


--
-- Name: tbr_entry_tags tbr_entry_tags_tag_id_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entry_tags
    ADD CONSTRAINT tbr_entry_tags_tag_id_challenge_id_fkey FOREIGN KEY (tag_id, challenge_id) REFERENCES public.tags(id, challenge_id) ON DELETE RESTRICT;


--
-- Name: tbr_entry_tags tbr_entry_tags_tbr_entry_id_challenge_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tbr_entry_tags
    ADD CONSTRAINT tbr_entry_tags_tbr_entry_id_challenge_id_fkey FOREIGN KEY (tbr_entry_id, challenge_id) REFERENCES public.tbr_entries(id, challenge_id) ON DELETE RESTRICT;


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO bookbingo_app;


--
-- Name: TABLE book_external_refs; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.book_external_refs TO bookbingo_app;


--
-- Name: TABLE books; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.books TO bookbingo_app;


--
-- Name: TABLE challenge_scoring_config; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.challenge_scoring_config TO bookbingo_app;


--
-- Name: TABLE challenges; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.challenges TO bookbingo_app;


--
-- Name: TABLE join_codes; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.join_codes TO bookbingo_app;


--
-- Name: TABLE memberships; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.memberships TO bookbingo_app;


--
-- Name: TABLE reading_eligible_tags; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reading_eligible_tags TO bookbingo_app;


--
-- Name: TABLE reading_scoring_tags; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reading_scoring_tags TO bookbingo_app;


--
-- Name: TABLE reading_tags; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.reading_tags TO bookbingo_app;


--
-- Name: TABLE readings; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.readings TO bookbingo_app;


--
-- Name: TABLE tags; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tags TO bookbingo_app;


--
-- Name: TABLE tbr_entries; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tbr_entries TO bookbingo_app;


--
-- Name: TABLE tbr_entry_tags; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tbr_entry_tags TO bookbingo_app;


--
-- Name: TABLE users; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.users TO bookbingo_app;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT,INSERT,DELETE,UPDATE ON TABLES TO bookbingo_app;


--
-- PostgreSQL database dump complete
--

\unrestrict bookbingo

