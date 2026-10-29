import { type Kysely } from 'kysely';

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema.createTable('library_user')
    .addColumn('libraryId', 'uuid', (col) => col.notNull().references('library.id').onDelete('cascade').onUpdate('cascade'))
    .addColumn('userId', 'uuid', (col) => col.notNull().references('user.id').onDelete('cascade').onUpdate('cascade'))
    .addPrimaryKeyConstraint('library_user_pkey', ['libraryId', 'userId']).execute();
  await db.schema.createIndex('library_user_libraryId_idx').on('library_user').column('libraryId').execute();
  await db.schema.createIndex('library_user_userId_idx').on('library_user').columns(['userId', 'libraryId']).execute();
}
export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable('library_user').execute();
}
