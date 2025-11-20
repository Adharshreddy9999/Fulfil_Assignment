from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Product
from ..schemas import ProductCreate, ProductListResponse, ProductRead, ProductUpdate
from ..tasks import enqueue_event


router = APIRouter(tags=["products"], prefix="/products")


@router.get("", response_model=ProductListResponse)
def list_products(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    sku: Optional[str] = None,
    name: Optional[str] = None,
    description: Optional[str] = None,
    active: Optional[bool] = None,
    db: Session = Depends(get_db),
) -> ProductListResponse:
    query = db.query(Product)

    if sku:
        query = query.filter(Product.sku.ilike(f"%{sku}%"))
    if name:
        query = query.filter(Product.name.ilike(f"%{name}%"))
    if description:
        query = query.filter(Product.description.ilike(f"%{description}%"))
    if active is not None:
        query = query.filter(Product.active == active)

    total = query.count()
    items = (
        query.order_by(Product.id)
        .offset((page - 1) * page_size)
        .limit(page_size)
        .all()
    )

    return ProductListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("", response_model=ProductRead, status_code=status.HTTP_201_CREATED)
def create_product(product_in: ProductCreate, db: Session = Depends(get_db)) -> ProductRead:
    sku_normalized = product_in.sku.lower()

    existing = db.query(Product).filter(Product.sku_normalized == sku_normalized).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="SKU already exists (case-insensitive)",
        )

    db_obj = Product(
        sku=product_in.sku,
        sku_normalized=sku_normalized,
        name=product_in.name,
        description=product_in.description,
        active=product_in.active,
    )
    db.add(db_obj)
    db.commit()
    db.refresh(db_obj)

    enqueue_event("product.created", {"id": db_obj.id, "sku": db_obj.sku})

    return db_obj


@router.put("/{product_id}", response_model=ProductRead)
def update_product(
    product_id: int,
    product_in: ProductUpdate,
    db: Session = Depends(get_db),
) -> ProductRead:
    db_obj = db.query(Product).get(product_id)
    if not db_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")

    update_data = product_in.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(db_obj, field, value)

    db.commit()
    db.refresh(db_obj)

    enqueue_event("product.updated", {"id": db_obj.id, "sku": db_obj.sku})

    return db_obj


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_product(product_id: int, db: Session = Depends(get_db)) -> Response:
    db_obj = db.query(Product).get(product_id)
    if not db_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")

    db.delete(db_obj)
    db.commit()

    enqueue_event("product.deleted", {"id": product_id, "sku": db_obj.sku})

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("", status_code=status.HTTP_200_OK)
def bulk_delete_products(db: Session = Depends(get_db)) -> dict:
    deleted = db.query(Product).delete(synchronize_session=False)
    db.commit()

    enqueue_event("product.bulk_deleted", {"deleted_count": deleted})

    return {"deleted": deleted}
