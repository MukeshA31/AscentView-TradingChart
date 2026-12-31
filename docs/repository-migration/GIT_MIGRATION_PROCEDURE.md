# AscentView — Git Migration Procedure

## 1. Pre-Migration Safety Backup
```bash
git checkout dev
git tag pre-split-backup-20261230 d761f90b186db6e22d0d78b54b68df01715325b5
git branch backup/monorepo-dev
```

## 2. Extract `ascentview-frontend` (preserving `apps/web` commit history)
```bash
git subtree split --prefix=apps/web -b split-frontend
mkdir ../ascentview-frontend && cd ../ascentview-frontend
git init -b main
git pull ../new-trading-view split-frontend
# Add remote after creating GitHub repo:
# git remote add origin https://github.com/MukeshA31/ascentview-frontend.git
# git push -u origin main
```

## 3. Extract `ascentview-backend` (preserving `apps/server` commit history)
```bash
cd ../new-trading-view
git subtree split --prefix=apps/server -b split-backend
mkdir ../ascentview-backend && cd ../ascentview-backend
git init -b main
git pull ../new-trading-view split-backend
# Add remote after creating GitHub repo:
# git remote add origin https://github.com/MukeshA31/ascentview-backend.git
# git push -u origin main
```

## 4. Rollback
The original monorepo (`dev` at `d761f90b186db6e22d0d78b54b68df01715325b5` and `backup/monorepo-dev`) remains untouched. To roll back, point `/ascentview` on the VPS back to `backup/monorepo-dev` and run `docker compose up -d`.
