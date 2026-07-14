from neo4j import GraphDatabase
from typing import Optional
import logging

logger = logging.getLogger(__name__)


class Neo4jManager:
    def __init__(self, uri: str, user: str, password: str):
        self.driver = GraphDatabase.driver(uri, auth=(user, password))

    def close(self) -> None:
        self.driver.close()

    def execute(self, query: str, params: Optional[dict] = None) -> list[dict]:
        params = params or {}
        with self.driver.session() as session:
            result = session.run(query, parameters=params)
            return [record.data() for record in result]

    def execute_write(self, query: str, params: Optional[dict] = None) -> int:
        params = params or {}

        def _execute(tx):
            result = tx.run(query, parameters=params)
            counters = result.consume().counters
            return counters.nodes_created + counters.relationships_created

        with self.driver.session() as session:
            return session.execute_write(_execute)

    def create_index(self) -> None:
        with self.driver.session() as session:
            session.run("CREATE INDEX entity_name IF NOT EXISTS FOR (e:Entity) ON (e.name)")
            session.run("CREATE INDEX document_id IF NOT EXISTS FOR (d:Document) ON (d.id)")
            session.run("CREATE INDEX document_filename IF NOT EXISTS FOR (d:Document) ON (d.filename)")
        logger.info("Neo4j indexes created")

    def get_graph_data(self) -> dict:
        nodes_query = """
        MATCH (n)
        RETURN collect({
            id: id(n),
            uuid: coalesce(n.uuid, n.filename, n.name, toString(id(n))),
            label: head(labels(n)),
            properties: properties(n)
        }) AS nodes
        """
        rels_query = """
        MATCH (a)-[r]->(b)
        RETURN collect({
            source: coalesce(a.uuid, a.filename, a.name, toString(id(a))),
            target: coalesce(b.uuid, b.filename, b.name, toString(id(b))),
            type: type(r),
            properties: properties(r)
        }) AS rels
        """

        with self.driver.session() as session:
            nodes_result = session.run(nodes_query).single()
            rels_result = session.run(rels_query).single()

        return {
            "nodes": nodes_result["nodes"] if nodes_result else [],
            "relationships": rels_result["rels"] if rels_result else [],
        }

    def delete_document(self, filename: str) -> None:
        """Delete a Document node and any entities left orphaned by its removal."""
        with self.driver.session() as session:
            session.run(
                "MATCH (d:Document {filename: $fname}) DETACH DELETE d",
                fname=filename,
            )
            # Entities no longer attached to any document lose their provenance
            session.run(
                "MATCH (e:Entity) WHERE NOT (e)-[:PART_OF]->(:Document) DETACH DELETE e"
            )
        logger.info(f"Deleted document '{filename}' and orphaned entities from graph")

    def clear_graph(self) -> None:
        with self.driver.session() as session:
            session.run("MATCH (n) DETACH DELETE n")
        logger.info("Neo4j graph cleared")


neo4j_manager: Optional[Neo4jManager] = None


def get_neo4j() -> Neo4jManager:
    global neo4j_manager
    if neo4j_manager is None:
        from app.core.config import get_settings
        settings = get_settings()
        neo4j_manager = Neo4jManager(
            uri=settings.neo4j_uri,
            user=settings.neo4j_user,
            password=settings.neo4j_password,
        )
        neo4j_manager.create_index()
    return neo4j_manager
