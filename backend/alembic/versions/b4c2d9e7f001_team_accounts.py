"""Local team accounts and project membership.

Revision ID: b4c2d9e7f001
Revises: f9e77754dd13
"""
from alembic import op
import sqlalchemy as sa

revision = "b4c2d9e7f001"
down_revision = "f9e77754dd13"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table("user_credentials",
                    sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
                    sa.Column("password_hash", sa.String(200), nullable=False),
                    sa.Column("is_admin", sa.Boolean(), nullable=False))
    op.create_table("api_sessions",
                    sa.Column("token_hash", sa.String(64), primary_key=True),
                    sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_api_sessions_user_id", "api_sessions", ["user_id"])
    op.create_table("repository_members",
                    sa.Column("id", sa.Integer(), primary_key=True),
                    sa.Column("repository_id", sa.Integer(), sa.ForeignKey("repositories.id", ondelete="CASCADE"), nullable=False),
                    sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
                    sa.UniqueConstraint("repository_id", "user_id"))
    op.create_index("ix_repository_members_repository_id", "repository_members", ["repository_id"])
    op.create_index("ix_repository_members_user_id", "repository_members", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_repository_members_user_id", table_name="repository_members")
    op.drop_index("ix_repository_members_repository_id", table_name="repository_members")
    op.drop_table("repository_members")
    op.drop_index("ix_api_sessions_user_id", table_name="api_sessions")
    op.drop_table("api_sessions")
    op.drop_table("user_credentials")
